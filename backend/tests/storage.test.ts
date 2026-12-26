import "./env-setup";

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { randomUUID } from "node:crypto";

import {
  commitStagedUpload,
  detectSignature,
  inspectStagedUpload,
  isSafeRelativePath,
  relativeSubmissionDir,
  removeStagedFiles,
  removeStoredFiles,
  stagingRoot,
  toAbsolutePath,
  uploadRoot,
} from "../src/lib/storage";
import { cleanupUploadDir, uploadDir } from "./env-setup";

function bytes(values: number[]) {
  return Buffer.from(values);
}

const PNG = bytes([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const WEBP = Buffer.concat([Buffer.from("RIFF", "ascii"), bytes([9, 0, 0, 0]), Buffer.from("WEBP", "ascii")]);
const HEIC = Buffer.concat([bytes([0, 0, 0, 24]), Buffer.from("ftyp", "ascii"), Buffer.from("heic", "ascii")]);
const AVIF = Buffer.concat([bytes([0, 0, 0, 24]), Buffer.from("ftyp", "ascii"), Buffer.from("av01", "ascii")]);
const AVIF_STANDARD = Buffer.concat([
  bytes([0, 0, 0, 24]),
  Buffer.from("ftyp", "ascii"),
  Buffer.from("mif1", "ascii"),
  bytes([0, 0, 0, 0]),
  Buffer.from("mif1", "ascii"),
  Buffer.from("avif", "ascii"),
]);
const M4A = Buffer.concat([bytes([0, 0, 0, 24]), Buffer.from("ftyp", "ascii"), Buffer.from("M4A ", "ascii")]);
const SAFARI_FMP4 = Buffer.concat([bytes([0, 0, 0, 20]), Buffer.from("ftyp", "ascii"), Buffer.from("iso6", "ascii")]);
const WEBM = bytes([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00]);
const OGG = Buffer.concat([Buffer.from("OggS", "ascii"), bytes([0, 2, 0, 0, 0, 0, 0, 0])]);
const MP3_ID3 = Buffer.concat([Buffer.from("ID3", "ascii"), bytes([4, 0, 0, 0, 0, 0, 10, 0, 0])]);
const WAV = Buffer.concat([Buffer.from("RIFF", "ascii"), bytes([36, 0, 0, 0]), Buffer.from("WAVE", "ascii")]);
const SVG = Buffer.from('<svg onload="alert(1)"></svg>', "utf8");

after(() => cleanupUploadDir());

describe("signature detection", () => {
  it("recognises the accepted image and audio containers", () => {
    assert.deepEqual(detectSignature(PNG), { family: "image", extension: "png" });
    assert.deepEqual(detectSignature(JPEG), { family: "image", extension: "jpg" });
    assert.deepEqual(detectSignature(WEBP), { family: "image", extension: "webp" });
    assert.deepEqual(detectSignature(HEIC), { family: "image", extension: "heic" });
    assert.deepEqual(detectSignature(AVIF), { family: "image", extension: "avif" });
    assert.deepEqual(detectSignature(AVIF_STANDARD), { family: "image", extension: "avif" });
    assert.deepEqual(detectSignature(M4A), { family: "audio", extension: "m4a" });
    assert.deepEqual(detectSignature(SAFARI_FMP4), { family: "audio", extension: "m4a" });
    assert.deepEqual(detectSignature(WEBM), { family: "audio", extension: "webm" });
    assert.deepEqual(detectSignature(OGG), { family: "audio", extension: "ogg" });
    assert.deepEqual(detectSignature(MP3_ID3), { family: "audio", extension: "mp3" });
    assert.deepEqual(detectSignature(WAV), { family: "audio", extension: "wav" });
  });

  it("rejects a file that is not an image or recording", () => {
    // An SVG carrying a script payload is the case that matters: its declared
    // MIME type is image/svg+xml, which the browser would happily render.
    assert.equal(detectSignature(SVG), null);
    assert.equal(detectSignature(Buffer.alloc(3)), null);
  });
});

describe("stored path safety", () => {
  it("accepts only submissions/<id>/<file> paths", () => {
    assert.equal(isSafeRelativePath("submissions/sub-1/att-1.jpg"), true);
    assert.equal(isSafeRelativePath(`submissions/${randomUUID()}/a.png`), true);
  });

  it("rejects traversal, absolute paths, extra depth and dot segments", () => {
    for (const candidate of [
      "../../etc/passwd",
      "submissions/../../etc/passwd",
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "submissions\\sub-1\\att-1.jpg",
      "submissions/sub-1/nested/att-1.jpg",
      "submissions/sub-1/",
      "submissions//att-1.jpg",
      "submissions/sub-1/.hidden",
      ".env/submissions/a",
      "",
      "uploads/sub-1/att-1.jpg",
    ]) {
      assert.equal(isSafeRelativePath(candidate), false, candidate);
      assert.throws(() => toAbsolutePath(candidate), /ATTACHMENT_NOT_FOUND|not found/);
    }
  });

  it("resolves a valid path inside UPLOAD_DIR", () => {
    const absolute = toAbsolutePath("submissions/sub-1/att-1.jpg");
    assert.equal(absolute, path.join(uploadRoot(), "submissions", "sub-1", "att-1.jpg"));
    assert.ok(absolute.startsWith(uploadRoot() + path.sep));
  });
});

describe("staged upload inspection and commit", () => {
  async function stage(content: Buffer) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "training-stage-"));
    const file = path.join(dir, `${randomUUID()}.upload`);
    await fs.writeFile(file, content);
    return file;
  }

  it("reports the real size and the extension derived from the bytes", async () => {
    const file = await stage(PNG);
    const inspected = await inspectStagedUpload(file, "image");
    assert.equal(inspected.extension, "png");
    assert.equal(inspected.family, "image");
    assert.equal(inspected.sizeBytes, PNG.length);
    await fs.rm(path.dirname(file), { recursive: true, force: true });
  });

  it("refuses a file whose contents do not match the field it arrived in", async () => {
    const file = await stage(JPEG);
    await assert.rejects(
      inspectStagedUpload(file, "audio"),
      /INVALID_ATTACHMENT_CONTENT|must contain an audio file/,
    );
    await fs.rm(path.dirname(file), { recursive: true, force: true });
  });

  it("refuses an unknown format", async () => {
    const file = await stage(SVG);
    await assert.rejects(
      inspectStagedUpload(file, "image"),
      /Only JPEG, PNG, WebP, HEIC or AVIF images/,
    );
    await fs.rm(path.dirname(file), { recursive: true, force: true });
  });

  it("moves the file to submissions/<submissionId>/<attachmentId>.<ext>", async () => {
    const file = await stage(WEBM);
    const inspected = await inspectStagedUpload(file, "audio");
    const submissionId = randomUUID();
    const attachmentId = randomUUID();

    const relative = await commitStagedUpload(
      file,
      submissionId,
      attachmentId,
      inspected.extension,
    );

    assert.equal(relative, `${relativeSubmissionDir(submissionId)}/${attachmentId}.webm`);
    const stored = await fs.stat(toAbsolutePath(relative));
    assert.equal(stored.size, WEBM.length);
    // The staged copy is gone: a commit moves rather than duplicates.
    await assert.rejects(fs.stat(file), { code: "ENOENT" });
    await fs.rm(path.dirname(file), { recursive: true, force: true });

    await removeStoredFiles([relative]);
    await assert.rejects(fs.stat(toAbsolutePath(relative)), { code: "ENOENT" });
  });

  it("treats deleting a missing file as success and clears staged paths", async () => {
    await removeStoredFiles(["submissions/sub-1/already-gone.jpg"]);

    const dir = stagingRoot();
    await fs.mkdir(dir, { recursive: true });
    const staged = path.join(dir, `${randomUUID()}.upload`);
    await fs.writeFile(staged, "x");
    await removeStagedFiles([staged]);
    await assert.rejects(fs.stat(staged), { code: "ENOENT" });
  });
});

it("keeps every stored file under the temporary UPLOAD_DIR", () => {
  assert.ok(uploadRoot().startsWith(uploadDir));
});
