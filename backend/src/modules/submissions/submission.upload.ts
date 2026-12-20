import fs from "node:fs";
import path from "node:path";

import type { Request, RequestHandler } from "express";
import multer from "multer";

import { AppError } from "../../middleware/error";
import { ensureUploadDirs, newStagingPath, removeStagedFiles } from "../../lib/storage";
import { readValidated, validate } from "../../middleware/validate";
import {
  IMAGE_FIELD,
  MAX_IMAGES_PER_SUBMISSION,
  MAX_SUBMISSION_BYTES,
  MAX_VOICE_PER_SUBMISSION,
  VOICE_FIELD,
  formatSizeLimit,
  submissionUploadBodySchema,
} from "./submission.schemas";
import type { UploadedAttachment } from "./submission.service";

declare global {
  namespace Express {
    interface Request {
      /** Absolute paths of every staged file this request opened, kept so that
       *  nothing survives an aborted or rejected upload. */
      stagedUploads: string[];
    }
  }
}

/**
 * Multer storage that names each staged file itself. Using a random server-side
 * name means the client's filename never touches the filesystem, and registering
 * the path when the stream *opens* (not when it finishes) means a truncated
 * upload is still on the cleanup list.
 */
const stagingStorage: multer.StorageEngine = {
  _handleFile(req, file, callback) {
    const destination = newStagingPath();
    req.stagedUploads ??= [];
    req.stagedUploads.push(destination);

    const sink = fs.createWriteStream(destination, { flags: "wx" });
    file.stream.pipe(sink);

    sink.on("error", (error) => callback(error));
    sink.on("finish", () =>
      callback(null, {
        destination: path.dirname(destination),
        filename: path.basename(destination),
        path: destination,
        size: fs.statSync(destination).size,
      }),
    );
  },

  _removeFile(_req, file, callback) {
    fs.unlink(file.path, (error) => callback(error ?? null));
  },
};

// `files` bounds how many parts are accepted, `fileSize` bounds each one, and
// both are set from the one submission budget.
const upload = multer({
  storage: stagingStorage,
  limits: {
    files: MAX_IMAGES_PER_SUBMISSION + MAX_VOICE_PER_SUBMISSION,
    fileSize: MAX_SUBMISSION_BYTES,
    fields: 4,
  },
});

/**
 * Drop anything the client sent that is not one of the two known file fields, so
 * an unexpected field cannot leak a file into the staging directory.
 */
export const acceptSubmissionUpload: RequestHandler = (req, res, next) => {
  req.stagedUploads ??= [];

  upload.fields([
    { name: IMAGE_FIELD, maxCount: MAX_IMAGES_PER_SUBMISSION },
    { name: VOICE_FIELD, maxCount: MAX_VOICE_PER_SUBMISSION },
  ])(req, res, (error) => {
    if (error) {
      void removeStagedFiles(req.stagedUploads);
      next(toUploadError(error));
      return;
    }
    next();
  });
};

const validateUploadBody = validate({
  body: submissionUploadBodySchema,
});

/** Runs after multer, because multipart text fields only exist once it has parsed. */
export const validateUploadFields: RequestHandler = (req, res, next) => {
  validateUploadBody(req, res, (error?: unknown) => {
    if (error) {
      void removeStagedFiles(req.stagedUploads ?? []);
      next(error);
      return;
    }
    next();
  });
};

/**
 * Remove whatever this request staged. The service moves files out of staging as
 * its last step, so anything still here after a failure belongs to this request
 * and has no row pointing at it.
 */
export function dropStagedUploads(req: Request): Promise<void> {
  return removeStagedFiles(req.stagedUploads ?? []);
}

function toUploadError(error: unknown): unknown {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return new AppError(
        413,
        "ATTACHMENT_TOO_LARGE",
        `Attachments must total at most ${formatSizeLimit(MAX_SUBMISSION_BYTES)} per submission.`,
      );
    }
    if (error.code === "LIMIT_UNEXPECTED_FILE" || error.code === "LIMIT_FILE_COUNT") {
      return new AppError(
        400,
        "VALIDATION_ERROR",
        `A submission takes at most ${MAX_IMAGES_PER_SUBMISSION} files in \`${IMAGE_FIELD}\` and one in \`${VOICE_FIELD}\`.`,
      );
    }
    if (error.code === "LIMIT_FIELD_COUNT" || error.code === "LIMIT_FIELD_KEY" || error.code === "LIMIT_FIELD_VALUE") {
      return new AppError(
        400,
        "VALIDATION_ERROR",
        "The upload form sent unexpected or oversized text fields.",
      );
    }
    if (error.code === "LIMIT_PART_COUNT") {
      return new AppError(400, "VALIDATION_ERROR", "The upload form sent too many parts.");
    }
  }
  return error;
}

/**
 * Turn multer's parts into the service's input. The field name decides the
 * attachment type, so a client cannot label a file as something it is not.
 */
export function readSubmissionUpload(req: Request): UploadedAttachment[] {
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
  const body = readValidated<{ voiceDurationSeconds?: string }>(req, "body");
  const voiceDurationSeconds = body.voiceDurationSeconds
    ? Number(body.voiceDurationSeconds)
    : null;

  const items: UploadedAttachment[] = [];

  for (const file of files[IMAGE_FIELD] ?? []) {
    items.push({
      type: "IMAGE",
      fileName: file.originalname || null,
      mimeType: file.mimetype,
      durationSeconds: null,
      stagingPath: file.path,
      sizeBytes: file.size,
    });
  }

  for (const file of files[VOICE_FIELD] ?? []) {
    items.push({
      type: "VOICE",
      fileName: file.originalname || null,
      mimeType: file.mimetype,
      durationSeconds: voiceDurationSeconds,
      stagingPath: file.path,
      sizeBytes: file.size,
    });
  }

  return items;
}

/** Multer only: the staging root must exist before the first request arrives. */
ensureUploadDirs();
