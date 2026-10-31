/**
 * End-to-end submission upload tests: HTTP request → multer → disk → Postgres.
 *
 * Needs the throwaway schema once:
 *
 *   npm run test:db        # creates company_training_test and pushes the schema
 *   USE_TEST_DB=1 npm test
 *
 * Without USE_TEST_DB every case below is skipped rather than pointed at the
 * development schema, which these tests would delete rows from.
 */
import "./env-setup";

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import cron from "node-cron";
import { Prisma } from "@prisma/client";

import { app } from "../src/app";
import { INTEGRATION_DATABASE_URL, uploadDir } from "./env-setup";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/lib/jwt";
import { MAX_SUBMISSION_BYTES } from "../src/modules/submissions/submission.schemas";

const SKIP = INTEGRATION_DATABASE_URL
  ? false
  : "USE_TEST_DB is not set — integration suite skipped";

/** `Uint8Array` is generic over ArrayBufferLike, which BlobPart rejects. */
type Bytes = Uint8Array<ArrayBuffer>;

function png(size: number): Bytes {
  const head = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const out = new Uint8Array(size) as Bytes;
  out.set(head);
  out.fill(0x20, head.length);
  return out;
}

function webm(size: number): Bytes {
  const head = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00,
  ]);
  const out = new Uint8Array(size) as Bytes;
  out.set(head);
  out.fill(0x20, head.length);
  return out;
}

let server: http.Server | undefined;
let port = 0;
let baseUrl = "";
let studentToken = "";
let otherToken = "";
let adminToken = "";
let learnerId = "";
let otherId = "";
let assignmentId = "";
let secondAssignmentId = "";
/** The submission created by the first case; every preview test reads it back. */
let firstSubmissionId = "";

async function json(url: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${url}`, options);
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
    [key: string]: unknown;
  } | null;
  return { response, body };
}

function auth(token: string) {
  return { headers: { Authorization: `Bearer ${token}` } };
}

function postFiles(url: string, token: string, parts: Array<[string, Blob, string]>, extra: Record<string, string> = {}) {
  const form = new FormData();
  for (const [field, value] of Object.entries(extra)) form.append(field, value);
  for (const [field, blob, name] of parts) form.append(field, blob, name);
  return json(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
}

function image(bytes: Bytes) {
  return new Blob([bytes], { type: "image/png" });
}

function voice(bytes: Bytes) {
  return new Blob([bytes], { type: "audio/webm" });
}

/** Every file physically stored under the temporary upload root. */
async function storedFiles(): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else found.push(path.relative(uploadDir, absolute).replaceAll("\\", "/"));
    }
  }
  await walk(uploadDir);
  return found;
}

async function submissionFiles(submissionId: string) {
  return prisma.courseSubmissionAttachment.findMany({
    where: { submissionId },
    select: { id: true, filePath: true, fileSizeBytes: true, mimeType: true },
  });
}

/** `0` + 10 digits. Derived from a UUID because users created in the same
 * millisecond would collide on the phone column, which is unique. */
function uniquePhone() {
  const digits = Array.from(randomUUID().replaceAll("-", ""), (char) =>
    Number.parseInt(char, 16) % 10,
  ).join("");
  return `0${digits.slice(0, 10)}`;
}

/**
 * A course and IN_PROGRESS assignment of its own. A submission is unique per
 * (user, course) and uploads are additive, so any case that counts attachments
 * or removes the last one needs a submission nobody else has written to.
 */
async function freshAssignment(userId: string) {
  const course = await prisma.course.create({
    data: { id: randomUUID(), title: `Isolated ${randomUUID()}`, default_duration_days: 7 },
  });
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);

  const assignment = await prisma.userCourseAssignment.create({
    data: {
      id: randomUUID(),
      user_id: userId,
      course_id: course.id,
      duration_days: 7,
      start_date: start,
      due_date: new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000),
      status: "IN_PROGRESS",
      started_at: new Date(),
    },
  });

  return assignment.id;
}

before(async () => {
  // Skipped suites still run the file-level hooks, and without the test database
  // DATABASE_URL points at the development schema. Touching it would be real data.
  if (!INTEGRATION_DATABASE_URL) return;

  const suffix = randomUUID().slice(0, 8);
  const branch = await prisma.branch.create({ data: { id: randomUUID(), name: `Test branch ${suffix}` } });
  const job = await prisma.job.create({ data: { id: randomUUID(), name: `Test job ${suffix}` } });

  const learner = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: `Upload learner ${suffix}`,
      phone: uniquePhone(),
      email: `upload-${suffix}@example.com`,
      passwordHash: "$2b$12$" + "x".repeat(53),
      gender: "MALE",
      role: "STUDENT",
      status: "ACTIVE",
      branchId: branch.id,
      jobId: job.id,
    },
  });
  const other = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: `Other learner ${suffix}`,
      phone: uniquePhone(),
      email: `other-${suffix}@example.com`,
      passwordHash: "$2b$12$" + "x".repeat(53),
      gender: "FEMALE",
      role: "STUDENT",
      status: "ACTIVE",
      branchId: branch.id,
      jobId: job.id,
    },
  });
  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: `Upload admin ${suffix}`,
      phone: uniquePhone(),
      email: `admin-${suffix}@example.com`,
      passwordHash: "$2b$12$" + "x".repeat(53),
      gender: "MALE",
      role: "ADMIN",
      status: "ACTIVE",
      branchId: branch.id,
      jobId: job.id,
    },
  });

  studentToken = signAccessToken({ sub: learner.id, role: "STUDENT" });
  otherToken = signAccessToken({ sub: other.id, role: "STUDENT" });
  adminToken = signAccessToken({ sub: admin.id, role: "ADMIN" });

  const course = await prisma.course.create({
    data: { id: randomUUID(), title: `Filesystem attachments ${suffix}`, default_duration_days: 7 },
  });
  const otherCourse = await prisma.course.create({
    data: { id: randomUUID(), title: `Filesystem attachments other ${suffix}`, default_duration_days: 7 },
  });

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const assignment = await prisma.userCourseAssignment.create({
    data: {
      id: randomUUID(),
      user_id: learner.id,
      course_id: course.id,
      duration_days: 7,
      start_date: today,
      due_date: new Date(today.getTime() + 6 * 24 * 60 * 60 * 1000),
      status: "IN_PROGRESS",
      started_at: new Date(),
    },
  });
  // A second assignment to the same learner: used for the cross-ownership checks.
  const secondAssignment = await prisma.userCourseAssignment.create({
    data: {
      id: randomUUID(),
      user_id: other.id,
      course_id: otherCourse.id,
      duration_days: 7,
      start_date: today,
      due_date: new Date(today.getTime() + 6 * 24 * 60 * 60 * 1000),
      status: "IN_PROGRESS",
      started_at: new Date(),
    },
  });

  assignmentId = assignment.id;
  secondAssignmentId = secondAssignment.id;
  learnerId = learner.id;
  otherId = other.id;

  server = app.listen(0);
  await new Promise((resolve) => server?.once("listening", resolve));
  port = (server.address() as { port: number }).port;
  baseUrl = `http://127.0.0.1:${port}/api/v1`;
});

after(async () => {
  // Importing app.ts schedules the daily notification job even when this suite
  // is skipped, and its timer would hold the process open.
  (cron as unknown as { shutdown(): void }).shutdown();

  if (!INTEGRATION_DATABASE_URL) return;

  // before() may have failed before it ever listened.
  await new Promise((resolve) => server?.close(resolve));
  await prisma.$disconnect();
});

describe(
  "submission attachments on the filesystem",
  { skip: SKIP },
  () => {
    it("stores files on disk and only a relative path in the database", async () => {
      const { response, body } = await postFiles(
        `/me/assignments/${assignmentId}/submissions`,
        studentToken,
        [
          ["images", image(png(64 * 1024)), "one.png"],
          ["images", image(png(32 * 1024)), "two.png"],
          ["voice", voice(webm(16 * 1024)), "note.webm"],
        ],
        { voiceDurationSeconds: "12" },
      );

      assert.equal(response.status, 201, JSON.stringify(body));
      const submission = (
        body as {
          submission: {
            id: string;
            attachments: Array<Record<string, unknown>>;
          };
        }
      ).submission;
      assert.equal(submission.attachments.length, 3);

      const rows = await submissionFiles(submission.id);
      assert.equal(rows.length, 3);
      firstSubmissionId = submission.id;
      for (const row of rows) {
        assert.match(row.filePath, /^submissions\/[0-9a-f-]+\/[0-9a-f-]+\.(png|webm)$/);
        const stats = await fs.stat(path.join(uploadDir, row.filePath));
        assert.equal(stats.size, row.fileSizeBytes);
      }

      // The extension comes from the bytes, not from the client's file name.
      assert.ok(rows.some((row) => row.filePath.endsWith(".webm")));

      // The API exposes metadata only: a stored path is never handed to a client.
      for (const attachment of submission.attachments) {
        assert.equal("filePath" in attachment, false);
      }
    });

    it("keeps the bytes out of Postgres: filePath replaced data", async () => {
      const columns = await prisma.$queryRaw<Array<{ column_name: string }>>(
        Prisma.sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'CourseSubmissionAttachment'`,
      );
      const names = columns.map((column) => column.column_name);
      assert.ok(names.includes("filePath"), `filePath missing: ${names.join(", ")}`);
      assert.ok(!names.includes("data"), `byte column still present: ${names.join(", ")}`);
    });

    it("rejects a single file above the limit while it is still being received", async () => {
      const before = await storedFiles();
      const { response, body } = await postFiles(
        `/me/assignments/${assignmentId}/submissions`,
        studentToken,
        [["images", image(png(MAX_SUBMISSION_BYTES + 256 * 1024)), "huge.png"]],
      );

      assert.equal(response.status, 413);
      assert.equal((body as { error: { code: string } }).error.code, "ATTACHMENT_TOO_LARGE");
      assert.match((body as { error: { message: string } }).error.message, /5 MB/);
      assert.deepEqual(await storedFiles(), before);
    });

    it("applies the budget to the submission, not to one request", async () => {
      const isolated = await freshAssignment(learnerId);
      const half = Math.floor(MAX_SUBMISSION_BYTES * 0.6);
      const first = await postFiles(
        `/me/assignments/${isolated}/submissions`,
        studentToken,
        [["images", image(png(half)), "half.png"]],
      );
      assert.equal(first.response.status, 201, JSON.stringify(first.body));

      const second = await postFiles(
        `/me/assignments/${isolated}/submissions`,
        studentToken,
        [["images", image(png(half)), "again.png"]],
      );
      assert.equal(second.response.status, 413);
      assert.equal((second.body as { error: { code: string } }).error.code, "ATTACHMENT_TOO_LARGE");

      // The rejected upload left nothing behind, so the first submission is intact.
      const submissionId = (first.body as { submission: { id: string } }).submission.id;
      const rows = await submissionFiles(submissionId);
      assert.equal(rows.length, 1);
      for (const row of rows) {
        await fs.stat(path.join(uploadDir, row.filePath));
      }
    });

    it("rejects a file that is not the kind its field claims", async () => {
      const before = await storedFiles();
      const markup = new TextEncoder().encode(
        "<svg xmlns='http://www.w3.org/2000/svg'><text>x</text></svg>",
      );
      const disguised = new Uint8Array(markup.length + 1024) as Bytes;
      disguised.set(markup);

      for (const parts of [
        // An SVG carrying markup, uploaded with an image MIME type.
        [["images", new Blob([disguised], { type: "image/svg+xml" }), "evil.svg"]] as Array<[string, Blob, string]>,
        // Real PNG bytes in the voice field: the field name is not the format.
        [["voice", new Blob([png(2048)], { type: "audio/webm" }), "voice.webm"]] as Array<[string, Blob, string]>,
      ]) {
        const { response, body } = await postFiles(
          `/me/assignments/${assignmentId}/submissions`,
          studentToken,
          parts,
        );
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.equal((body as { error: { code: string } }).error.code, "INVALID_ATTACHMENT_CONTENT");
      }

      assert.deepEqual(await storedFiles(), before);
    });

    it("serves the owner's files with safe headers and range support", async () => {
      const list = await prisma.courseSubmission.findUniqueOrThrow({
        where: { id: firstSubmissionId },
        select: { id: true, attachments: { select: { id: true, filePath: true }, orderBy: { createdAt: "asc" } } },
      });
      const attachment = list.attachments[0];
      const url = `/me/submissions/attachments/${attachment.id}/preview`;

      const full = await fetch(`${baseUrl}${url}`, auth(studentToken));
      assert.equal(full.status, 200);
      assert.equal(full.headers.get("cache-control"), "private, no-store");
      assert.equal(full.headers.get("x-content-type-options"), "nosniff");
      assert.match(full.headers.get("content-security-policy") ?? "", /sandbox/);
      assert.match(full.headers.get("content-disposition") ?? "", /^inline; filename=/);
      assert.equal(full.headers.get("accept-ranges"), "bytes");
      await full.body?.cancel();

      const ranged = await fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${studentToken}`, Range: "bytes=0-99" },
      });
      assert.equal(ranged.status, 206);
      assert.equal(ranged.headers.get("content-length"), "100");
      assert.equal(ranged.headers.get("content-range"), `bytes 0-99/${(await fs.stat(path.join(uploadDir, attachment.filePath))).size}`);
      await ranged.body?.cancel();

      // Another learner cannot read it, even though the attachment id is valid.
      const foreign = await fetch(`${baseUrl}${url}`, auth(otherToken));
      assert.equal(foreign.status, 404);
      await foreign.body?.cancel();

      const anonymous = await fetch(`${baseUrl}${url}`);
      assert.equal(anonymous.status, 401);
      await anonymous.body?.cancel();
    });

    it("lets an admin preview through the submissions route but not a learner", async () => {
      const submission = await prisma.courseSubmission.findUniqueOrThrow({
        where: { id: firstSubmissionId },
        select: { id: true, attachments: { select: { id: true }, orderBy: { createdAt: "asc" } } },
      });
      const url = `/submissions/${submission.id}/attachments/${submission.attachments[0].id}/preview`;

      const asAdmin = await fetch(`${baseUrl}${url}`, auth(adminToken));
      assert.equal(asAdmin.status, 200);
      await asAdmin.body?.cancel();

      const asStudent = await fetch(`${baseUrl}${url}`, auth(studentToken));
      assert.equal(asStudent.status, 403);
      await asStudent.body?.cancel();
    });

    it("never serves the upload directory as static content", async () => {
      const submission = await prisma.courseSubmission.findUniqueOrThrow({
        where: { id: firstSubmissionId },
        select: { attachments: { select: { filePath: true }, orderBy: { createdAt: "asc" } } },
      });
      const relative = submission.attachments[0].filePath;

      for (const guess of [`/${relative}`, `/uploads/${relative}`, `/static/${relative}`]) {
        const response = await fetch(`http://127.0.0.1:${port}${guess}`);
        assert.equal(response.status, 404, guess);
        await response.body?.cancel();
      }
    });

    it("deletes the stored file when its row is removed", async () => {
      const isolated = await freshAssignment(learnerId);
      const created = await postFiles(
        `/me/assignments/${isolated}/submissions`,
        studentToken,
        [["images", image(png(4096)), "single.png"]],
      );
      assert.equal(created.response.status, 201);
      const submissionId = (created.body as { submission: { id: string } }).submission.id;
      const [only] = await submissionFiles(submissionId);
      const stored = path.join(uploadDir, only.filePath);
      await fs.stat(stored);

      const { response } = await json(
        `/me/assignments/${isolated}/submissions/attachments/${only.id}`,
        { method: "DELETE", ...auth(studentToken) },
      );
      assert.equal(response.status, 200);

      await assert.rejects(fs.stat(stored), { code: "ENOENT" });
      assert.equal(
        await prisma.courseSubmission.count({ where: { id: submissionId } }),
        0,
        "removing the last attachment removes the submission row too",
      );
    });

    it("removes every file when an admin re-does a submission", async () => {
      const isolated = await freshAssignment(learnerId);
      const created = await postFiles(
        `/me/assignments/${isolated}/submissions`,
        studentToken,
        [
          ["images", image(png(2048)), "redo-one.png"],
          ["voice", voice(webm(2048)), "redo.webm"],
        ],
        { voiceDurationSeconds: "3" },
      );
      assert.equal(created.response.status, 201);
      const submissionId = (created.body as { submission: { id: string } }).submission.id;
      const rows = await submissionFiles(submissionId);
      assert.equal(rows.length, 2);

      const { response } = await json(`/submissions/${submissionId}/redo`, {
        method: "POST",
        ...auth(adminToken),
      });
      assert.equal(response.status, 200);

      for (const row of rows) {
        await assert.rejects(fs.stat(path.join(uploadDir, row.filePath)), { code: "ENOENT" });
      }
    });

    it("removes every file when the assignment is deleted", async () => {
      const created = await postFiles(
        `/me/assignments/${secondAssignmentId}/submissions`,
        otherToken,
        [["images", image(png(2048)), "remove-me.png"]],
      );
      assert.equal(created.response.status, 201);
      const submissionId = (created.body as { submission: { id: string } }).submission.id;
      const [row] = await submissionFiles(submissionId);

      const { response } = await json(
        `/assignments/${secondAssignmentId}`,
        { method: "DELETE", ...auth(adminToken) },
      );
      assert.equal(response.status, 200);

      await assert.rejects(fs.stat(path.join(uploadDir, row.filePath)), { code: "ENOENT" });
    });

    it("leaves no unreferenced files once the work is cleaned up", async () => {
      const referenced = new Set(
        (await prisma.courseSubmissionAttachment.findMany({ select: { filePath: true } })).map(
          (row) => row.filePath,
        ),
      );
      const leftovers = await storedFiles();
      assert.deepEqual(
        leftovers.filter((file) => !file.startsWith("staging/") && !referenced.has(file)),
        [],
      );
    });
  },
);
