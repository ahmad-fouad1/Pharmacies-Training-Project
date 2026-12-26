import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import { Router, type Request, type Response } from "express";

import { MIME_BY_EXTENSION } from "../../lib/storage";
import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import { AppError } from "../../middleware/error";
import {
  submissionAttachmentIdParamSchema,
  submissionAttachmentParamSchema,
  submissionAssignmentParamSchema,
  submissionFilterSchema,
  submissionIdParamSchema,
  submissionReviewSchema,
  type SubmissionAttachmentIdParam,
  type SubmissionAttachmentParam,
  type SubmissionAssignmentParam,
  type SubmissionFilterQuery,
  type SubmissionIdParam,
  type SubmissionReviewInput,
} from "./submission.schemas";
import {
  deleteMySubmissionAttachment,
  getMySubmissionAttachmentForPreview,
  getSubmissionAttachmentForPreview,
  getSubmissionById,
  listSubmissions,
  redoSubmission,
  reviewSubmission,
  submitMyAssignment,
  type AttachmentStream,
} from "./submission.service";
import {
  acceptSubmissionUpload,
  dropStagedUploads,
  readSubmissionUpload,
  validateUploadFields,
} from "./submission.upload";

export const submissionRouter = Router();

const adminOnly = sequence(authenticate, requireRole("ADMIN"));

// GET /api/v1/submissions — admin moderation queue.
submissionRouter.get(
  "/",
  adminOnly,
  validate({ query: submissionFilterSchema }),
  async (req, res) => {
    const result = await listSubmissions(
      readValidated<SubmissionFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/submissions/:id
submissionRouter.get(
  "/:id",
  adminOnly,
  validate({ params: submissionIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<SubmissionIdParam>(req, "params");
    const result = await getSubmissionById(id);
    return res.status(200).json(result);
  },
);

// GET /api/v1/submissions/:id/attachments/:attachmentId/preview
// Streams the stored file so the browser can render images / play audio without
// downloading. Supports HTTP Range for <audio> seeking (Safari requires 206).
submissionRouter.get(
  "/:id/attachments/:attachmentId/preview",
  adminOnly,
  validate({ params: submissionAttachmentParamSchema }),
  async (req, res) => {
    const { id, attachmentId } = readValidated<SubmissionAttachmentParam>(
      req,
      "params",
    );
    const attachment = await getSubmissionAttachmentForPreview(id, attachmentId);
    return sendAttachmentStream(req, res, attachment);
  },
);

// POST /api/v1/submissions/:id/review — create or replace the single review.
submissionRouter.post(
  "/:id/review",
  adminOnly,
  validate({ params: submissionIdParamSchema, body: submissionReviewSchema }),
  async (req, res) => {
    const { id } = readValidated<SubmissionIdParam>(req, "params");
    const result = await reviewSubmission(
      id,
      readValidated<SubmissionReviewInput>(req, "body"),
    );
    return res.status(result.created ? 201 : 200).json({ submission: result.submission });
  },
);

// POST /api/v1/submissions/:id/redo — admin triggers full redo (deletes submission + resets assignment).
submissionRouter.post(
  "/:id/redo",
  adminOnly,
  validate({ params: submissionIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<SubmissionIdParam>(req, "params");
    const result = await redoSubmission(id);
    return res.status(200).json(result);
  },
);

export const meSubmissionRouter = Router();

meSubmissionRouter.use(authenticate);

// POST /api/v1/me/assignments/:id/submissions — additive upload (appends new files).
// multipart/form-data: `images` (up to 10 files) and `voice` (one file), with the
// optional `voiceDurationSeconds` text field sent before the files.
meSubmissionRouter.post(
  "/assignments/:id/submissions",
  validate({ params: submissionAssignmentParamSchema }),
  acceptSubmissionUpload,
  validateUploadFields,
  async (req: Request, res: Response) => {
    const { id } = readValidated<SubmissionAssignmentParam>(req, "params");
    try {
      const result = await submitMyAssignment(req.user!.id, id, readSubmissionUpload(req));
      return res.status(result.created ? 201 : 200).json({ submission: result.submission });
    } catch (error) {
      // The service unlinks files it already stored; whatever is still in staging
      // belongs to this failed request and would otherwise be orphaned.
      await dropStagedUploads(req);
      throw error;
    }
  },
);

// DELETE /api/v1/me/assignments/:id/submissions/attachments/:attachmentId
meSubmissionRouter.delete(
  "/assignments/:id/submissions/attachments/:attachmentId",
  validate({ params: submissionAttachmentParamSchema }),
  async (req: Request, res: Response) => {
    const { id, attachmentId } = readValidated<SubmissionAttachmentParam>(
      req,
      "params",
    );
    const result = await deleteMySubmissionAttachment(
      req.user!.id,
      id,
      attachmentId,
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/me/submissions/attachments/:attachmentId/preview — the student's
// own files, served with the same headers as the admin preview. Without this
// route only an administrator could ever look at a submitted image or recording.
meSubmissionRouter.get(
  "/submissions/attachments/:attachmentId/preview",
  validate({ params: submissionAttachmentIdParamSchema }),
  async (req: Request, res: Response) => {
    // There is no assignment id in this path: ownership is decided by the
    // authenticated user, and the attachment is checked against it.
    const { attachmentId } = readValidated<SubmissionAttachmentIdParam>(
      req,
      "params",
    );
    const attachment = await getMySubmissionAttachmentForPreview(
      req.user!.id,
      attachmentId,
    );
    return sendAttachmentStream(req, res, attachment);
  },
);

/**
 * Stream a stored attachment with the headers the review UI relies on. Every
 * response is uncacheable and sandboxed because the bytes come from a student
 * upload whose contents the server cannot vouch for.
 */
async function sendAttachmentStream(
  req: Request,
  res: Response,
  attachment: AttachmentStream,
) {
  let total: number;
  try {
    total = (await fs.stat(attachment.absolutePath)).size;
  } catch {
    throw new AppError(
      404,
      "ATTACHMENT_FILE_MISSING",
      "The stored file for this attachment is missing from the upload directory.",
    );
  }

  const ext = path.extname(attachment.absolutePath).slice(1).toLowerCase();
  const contentType = MIME_BY_EXTENSION[ext] ?? attachment.mimeType;

  res.setHeader("Content-Type", contentType);
  res.setHeader(
    "Content-Disposition",
    buildContentDisposition(attachment.fileName),
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Accept-Ranges", "bytes");

  const range = parseRangeHeader(req.headers.range, total);

  if (range === "invalid") {
    res.setHeader("Content-Range", `bytes */${total}`);
    return res.status(416).end();
  }

  const stream = createReadStream(
    attachment.absolutePath,
    range ? { start: range.start, end: range.end } : undefined,
  );

  if (range) {
    res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
    res.setHeader("Content-Length", String(range.end - range.start + 1));
    res.status(206);
  } else {
    res.setHeader("Content-Length", String(total));
    res.status(200);
  }

  return new Promise<Response>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    res.once("close", () => {
      if (!stream.destroyed) stream.destroy();
      finish();
    });

    stream.once("error", () => {
      if (!stream.destroyed) stream.destroy();
      if (!res.headersSent) {
        res.status(500).end();
      } else if (!res.writableEnded) {
        res.end();
      }
      finish();
    });

    stream.once("close", finish);
    stream.pipe(res);
  });
}

export function buildContentDisposition(fileName: string | null): string {
  const base = (fileName ?? "attachment").trim() || "attachment";
  const cleaned =
    Array.from(base)
      .filter((char) => {
        const code = char.charCodeAt(0);
        return code >= 32 && code !== 127 && char !== '"' && char !== "\\";
      })
      .join("") || "attachment";

  const hasNonAscii = Array.from(cleaned).some((char) => char.charCodeAt(0) > 126);
  const replaced = cleaned.replace(/[^\x20-\x7e]/g, "_");
  const hasAsciiAlnum = /[A-Za-z0-9]/.test(replaced);
  const safeExtMatch = /\.([A-Za-z0-9]{1,10})$/.exec(cleaned);
  const asciiFallback = hasAsciiAlnum
    ? replaced
    : safeExtMatch
      ? `attachment.${safeExtMatch[1]}`
      : "attachment";

  if (hasNonAscii) {
    return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
  }
  return `inline; filename="${asciiFallback}"`;
}

type ParsedRange = { start: number; end: number } | null | "invalid";

function parseRangeHeader(header: string | undefined, total: number): ParsedRange {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return "invalid";

  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";

  let start: number;
  let end: number;

  if (rawStart === "") {
    // Suffix form: bytes=-N → last N bytes.
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return "invalid";
    if (total === 0) return "invalid";
    start = Math.max(total - suffixLength, 0);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? total - 1 : Number(rawEnd);
    if (!Number.isInteger(start) || !Number.isInteger(end)) return "invalid";
    if (start > end || start >= total) return "invalid";
    end = Math.min(end, total - 1);
  }

  if (total === 0) return "invalid";
  return { start, end };
}
