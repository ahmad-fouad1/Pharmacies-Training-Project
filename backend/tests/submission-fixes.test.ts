import "./env-setup";

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { after, describe, it } from "node:test";
import type { Request, Response } from "express";

import { inspectStagedUpload, newStagingPath } from "../src/lib/storage";
import { buildContentDisposition } from "../src/modules/submissions/submission.routes";
import { validateUploadFields } from "../src/modules/submissions/submission.upload";
import { cleanupUploadDir } from "./env-setup";

after(() => cleanupUploadDir());

describe("buildContentDisposition", () => {
  it("keeps plain ASCII filenames simple", () => {
    assert.equal(buildContentDisposition("report.png"), 'inline; filename="report.png"');
  });

  it("handles Arabic filenames with ASCII fallback and RFC 5987 filename*", () => {
    const header = buildContentDisposition("صورة الواجب.jpg");
    assert.ok(!/[^\x20-\x7e]/.test(header), "Header must contain only printable ASCII");
    assert.ok(header.includes('filename="'));
    assert.ok(header.includes("filename*=UTF-8''"));
    assert.ok(header.includes(encodeURIComponent("صورة الواجب.jpg")));
  });

  it("strips quotes, backslashes, and control characters", () => {
    const header = buildContentDisposition('bad"name\r\n\\test.png');
    assert.equal(header, 'inline; filename="badname test.png"'.replace("badname test", "badnametest"));
  });

  it("falls back to attachment when filename is null or empty", () => {
    assert.equal(buildContentDisposition(null), 'inline; filename="attachment"');
    assert.equal(buildContentDisposition("   "), 'inline; filename="attachment"');
  });
});

describe("inspectStagedUpload canonical mimeType", () => {
  it("returns image/png for PNG bytes", async () => {
    const filePath = newStagingPath();
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    await fs.writeFile(filePath, png);

    const inspected = await inspectStagedUpload(filePath, "image");
    assert.equal(inspected.extension, "png");
    assert.equal(inspected.mimeType, "image/png");
  });

  it("returns audio/webm for WebM bytes", async () => {
    const filePath = newStagingPath();
    const webm = Buffer.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00,
    ]);
    await fs.writeFile(filePath, webm);

    const inspected = await inspectStagedUpload(filePath, "audio");
    assert.equal(inspected.extension, "webm");
    assert.equal(inspected.mimeType, "audio/webm");
  });
});

describe("validateUploadFields cleanup", () => {
  it("deletes staged files when voiceDurationSeconds validation fails", async () => {
    const stagedPath = newStagingPath();
    await fs.writeFile(stagedPath, Buffer.from("staged"));

    const req = {
      body: { voiceDurationSeconds: "not-a-number" },
      stagedUploads: [stagedPath],
    } as unknown as Request;
    const res = {} as Response;

    const receivedError = await new Promise<unknown>((resolve) => {
      validateUploadFields(req, res, (err?: unknown) => resolve(err));
    });

    assert.ok(receivedError, "Expected validation error");

    // Allow the best-effort async unlink to complete.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await assert.rejects(() => fs.stat(stagedPath));
  });
});
