import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import { env } from "../config/env";
import { AppError } from "../middleware/error";

/**
 * Submission attachment storage.
 *
 * The database never holds bytes: it stores the path of a file *relative to
 * UPLOAD_DIR*, in the form `submissions/<submissionId>/<attachmentId>.<ext>`.
 * Keeping the prefix and the filename derived from server-generated ids means a
 * stored path can never be influenced by the client, and moving UPLOAD_DIR is a
 * complete relocation of every uploaded file.
 */
const SUBMISSIONS_ROOT = "submissions";
const STAGING_ROOT = "staging";

/** Multer writes here first; a file only reaches `submissions/…` once every check passes. */
const STAGING_SUFFIX = ".upload";

export type AttachmentFamily = "image" | "audio";

export function uploadRoot(): string {
  return path.resolve(env.UPLOAD_DIR);
}

export function stagingRoot(): string {
  return path.join(uploadRoot(), STAGING_ROOT);
}

/** Multer's destination must already exist when a request arrives. */
export function ensureUploadDirs(): void {
  mkdirSync(stagingRoot(), { recursive: true });
}

export function newStagingPath(): string {
  return path.join(stagingRoot(), `${randomUUID()}${STAGING_SUFFIX}`);
}

export function relativeSubmissionDir(submissionId: string): string {
  return `${SUBMISSIONS_ROOT}/${submissionId}`;
}

/**
 * Resolve a stored relative path against UPLOAD_DIR and refuse anything that
 * escapes it, so a tampered database row cannot make the API read arbitrary
 * files. `..` segments, absolute paths and symlinked escapes all land outside
 * the resolved prefix.
 */
export function toAbsolutePath(relative: string): string {
  const root = uploadRoot();
  if (!isSafeRelativePath(relative)) {
    throw notFound();
  }
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw notFound();
  }
  return resolved;
}

export function isSafeRelativePath(relative: string): boolean {
  if (
    !relative ||
    path.isAbsolute(relative) ||
    relative.includes("\\") ||
    /^[/.]/.test(relative)
  ) {
    return false;
  }
  const segments = relative.split("/");
  return (
    segments.length === 3 &&
    segments[0] === SUBMISSIONS_ROOT &&
    // Generated names are `<uuid>.<ext>`, so no segment may be hidden or relative.
    segments.every((segment) => segment !== "" && !segment.startsWith("."))
  );
}

export type InspectedUpload = {
  /** Extension chosen from the file's own bytes, never from the client name. */
  extension: string;
  family: AttachmentFamily;
  mimeType: string;
  sizeBytes: number;
};

export const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  avif: "image/avif",
  webm: "audio/webm",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
};

const SIGNATURE_LENGTH = 64;

function ascii(buffer: Buffer, from: number, to: number): string {
  return buffer.subarray(from, to).toString("ascii");
}

const IMAGE_AVIF_BRANDS = new Set(["avif", "avis", "av01"]);

const IMAGE_HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "hens",
  "mif1",
  "msf1",
]);

const AUDIO_MP4_BRANDS = new Set([
  "M4A ",
  "M4B ",
  "mp42",
  "isom",
  "iso2",
  "mp41",
  "iso5",
  "iso6",
  "dash",
  "3gp4",
  "3gp5",
  "3gp6",
  "3g2a",
  "f4a ",
  "mmp4",
]);

/**
 * Identify a file from its leading bytes. The declared MIME type is deliberately
 * not consulted — browsers and OS pickers disagree about it, and a mismatch is
 * exactly what this check exists to catch.
 */
export function detectSignature(head: Buffer): {
  family: AttachmentFamily;
  extension: string;
} | null {
  if (head.length < 4) return null;

  // JPEG
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { family: "image", extension: "jpg" };
  }

  // PNG
  if (
    head[0] === 0x89 &&
    ascii(head, 1, 4) === "PNG" &&
    head.length >= 8 &&
    ascii(head, 4, 8) === "\r\n\u001a\n"
  ) {
    return { family: "image", extension: "png" };
  }

  if (head.length >= 12) {
    const riff = ascii(head, 0, 4) === "RIFF";
    if (riff && ascii(head, 8, 12) === "WEBP") {
      return { family: "image", extension: "webp" };
    }
    if (riff && ascii(head, 8, 12) === "WAVE") {
      return { family: "audio", extension: "wav" };
    }
    if (ascii(head, 4, 8) === "ftyp") {
      const brand = ascii(head, 8, 12);
      const boxSize = head.readUInt32BE(0);
      const ftypEnd = boxSize >= 16 ? Math.min(head.length, boxSize) : head.length;
      const compatBrands: string[] = [];
      for (let offset = 16; offset + 4 <= ftypEnd; offset += 4) {
        compatBrands.push(ascii(head, offset, offset + 4));
      }

      if (
        IMAGE_AVIF_BRANDS.has(brand) ||
        compatBrands.some((compat) => IMAGE_AVIF_BRANDS.has(compat))
      ) {
        return { family: "image", extension: "avif" };
      }
      if (IMAGE_HEIF_BRANDS.has(brand)) {
        return { family: "image", extension: "heic" };
      }
      if (
        AUDIO_MP4_BRANDS.has(brand) ||
        compatBrands.some((compat) => AUDIO_MP4_BRANDS.has(compat))
      ) {
        return { family: "audio", extension: "m4a" };
      }
    }
  }

  // Matroska / WebM (MediaRecorder's default container in Chrome and Edge)
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { family: "audio", extension: "webm" };
  }

  // Ogg (MediaRecorder in Firefox)
  if (ascii(head, 0, 4) === "OggS") {
    return { family: "audio", extension: "ogg" };
  }

  // MP3 with ID3v2 header
  if (
    head.length >= 10 &&
    ascii(head, 0, 3) === "ID3" &&
    head[3] >= 2 &&
    head[3] <= 4 &&
    head[4] < 0xff &&
    (head[6] & 0x80) === 0 &&
    (head[7] & 0x80) === 0 &&
    (head[8] & 0x80) === 0 &&
    (head[9] & 0x80) === 0
  ) {
    return { family: "audio", extension: "mp3" };
  }

  // Raw MP3 (MPEG Audio Layer III frame sync)
  if (
    head[0] === 0xff &&
    (head[1] & 0xe0) === 0xe0 &&
    ((head[1] >> 3) & 0x03) !== 0x01 &&
    ((head[1] >> 1) & 0x03) === 0x01 &&
    ((head[2] >> 4) & 0x0f) !== 0x00 &&
    ((head[2] >> 4) & 0x0f) !== 0x0f &&
    ((head[2] >> 2) & 0x03) !== 0x03
  ) {
    return { family: "audio", extension: "mp3" };
  }

  return null;
}

/**
 * Read the leading bytes and the real size of a staged upload, and confirm it is
 * the kind of file the student claimed to attach.
 */
export async function inspectStagedUpload(
  stagingPath: string,
  expectedFamily: AttachmentFamily,
): Promise<InspectedUpload> {
  let sizeBytes: number;
  let head: Buffer;

  try {
    const stats = await fs.stat(stagingPath);
    sizeBytes = stats.size;

    const handle = await fs.open(stagingPath, "r");
    try {
      const buffer = Buffer.alloc(SIGNATURE_LENGTH);
      const { bytesRead } = await handle.read(buffer, 0, SIGNATURE_LENGTH, 0);
      head = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    throw new AppError(
      400,
      "INVALID_ATTACHMENT_CONTENT",
      "An uploaded file could not be read from storage.",
    );
  }

  const detected = detectSignature(head);
  if (!detected) {
    throw new AppError(
      400,
      "INVALID_ATTACHMENT_CONTENT",
      "Only JPEG, PNG, WebP, HEIC or AVIF images and WebM, Ogg, M4A, MP3 or WAV audio recordings can be attached.",
    );
  }

  if (detected.family !== expectedFamily) {
    throw new AppError(
      400,
      "INVALID_ATTACHMENT_CONTENT",
      detected.family === "image"
        ? "The voice recording field must contain an audio file."
        : "Image attachments must be JPEG, PNG, WebP, HEIC or AVIF files.",
    );
  }

  return {
    extension: detected.extension,
    family: detected.family,
    mimeType: MIME_BY_EXTENSION[detected.extension] ?? "application/octet-stream",
    sizeBytes,
  };
}

/**
 * Move a staged file into its submission directory and return the path to store.
 * The database write happens after this, so a failed write is answered by
 * removing the file again (see `removeStoredFiles`).
 */
export async function commitStagedUpload(
  stagingPath: string,
  submissionId: string,
  attachmentId: string,
  extension: string,
): Promise<string> {
  const relative = `${relativeSubmissionDir(submissionId)}/${attachmentId}.${extension}`;
  const absolute = toAbsolutePath(relative);

  await fs.mkdir(path.dirname(absolute), { recursive: true });

  try {
    await fs.rename(stagingPath, absolute);
  } catch {
    // Cross-device staging (a separate volume or tmpfs) falls back to copy+delete.
    try {
      await fs.copyFile(stagingPath, absolute);
      await fs.unlink(stagingPath);
    } catch (error) {
      await removeStoredFiles([relative]);
      throw error;
    }
  }

  return relative;
}

/** Best-effort deletion; a missing file is success, anything else is logged. */
export async function removeStoredFiles(relatives: string[]): Promise<void> {
  for (const relative of relatives) {
    await removeOne(relative, toAbsolutePath);
  }
}

/** Best-effort deletion of multer's staging files, which are absolute paths. */
export async function removeStagedFiles(absolutePaths: string[]): Promise<void> {
  for (const absolutePath of absolutePaths) {
    await removeOne(absolutePath, (value) => value);
  }
}

async function removeOne(
  target: string,
  resolve: (value: string) => string,
): Promise<void> {
  try {
    await fs.unlink(resolve(target));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // The file is already gone, which is what the caller wanted.
    if (code !== "ENOENT" && code !== "ERR_FS_FILE_NOT_FOUND") {
      console.warn(`[storage] could not delete ${target}:`, error);
    }
  }
}

function notFound() {
  return new AppError(
    404,
    "ATTACHMENT_NOT_FOUND",
    "The requested attachment was not found in this submission.",
  );
}
