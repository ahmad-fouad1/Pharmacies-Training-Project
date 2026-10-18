import { Router, type Request, type Response } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  submissionAssignmentParamSchema,
  submissionAttachmentParamSchema,
  submissionCreateSchema,
  submissionFilterSchema,
  submissionIdParamSchema,
  submissionReviewSchema,
  type SubmissionAssignmentParam,
  type SubmissionAttachmentParam,
  type SubmissionCreateInput,
  type SubmissionFilterQuery,
  type SubmissionIdParam,
  type SubmissionReviewInput,
} from "./submission.schemas";
import {
  deleteMySubmissionAttachment,
  getSubmissionAttachmentForPreview,
  getSubmissionById,
  listSubmissions,
  reviewSubmission,
  submitMyAssignment,
} from "./submission.service";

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
// Serves bytes inline so the browser can render images / play audio without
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

    res.setHeader("Content-Type", attachment.mimeType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${sanitizeFileName(attachment.fileName)}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Accept-Ranges", "bytes");

    const total = attachment.data.length;
    const range = parseRangeHeader(req.headers.range, total);

    if (range === "invalid") {
      res.setHeader("Content-Range", `bytes */${total}`);
      return res.status(416).end();
    }

    if (range) {
      const slice = attachment.data.subarray(range.start, range.end + 1);
      res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
      res.setHeader("Content-Length", String(slice.length));
      return res.status(206).end(slice);
    }

    res.setHeader("Content-Length", String(total));
    return res.status(200).end(attachment.data);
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

export const meSubmissionRouter = Router();

meSubmissionRouter.use(authenticate);

// POST /api/v1/me/assignments/:id/submissions — full replace (or first submit).
meSubmissionRouter.post(
  "/assignments/:id/submissions",
  validate({ params: submissionAssignmentParamSchema, body: submissionCreateSchema }),
  async (req: Request, res: Response) => {
    const { id } = readValidated<SubmissionAssignmentParam>(req, "params");
    const result = await submitMyAssignment(
      req.user!.id,
      id,
      readValidated<SubmissionCreateInput>(req, "body"),
    );
    return res.status(result.created ? 201 : 200).json({ submission: result.submission });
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

function sanitizeFileName(fileName: string | null): string {
  const base = (fileName ?? "attachment").trim() || "attachment";
  const cleaned = Array.from(base)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127 && char !== '"' && char !== "\\";
    })
    .join("");
  return cleaned || "attachment";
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
