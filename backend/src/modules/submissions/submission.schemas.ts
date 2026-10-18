import { z } from "zod";

import { paginationQuerySchema } from "../../lib/pagination";

export const ATTACHMENT_TYPES = ["IMAGE", "VOICE"] as const;
export const REVIEW_STATUSES = ["NOT_REVIEWED", "REVIEWED"] as const;
export const MAX_IMAGES_PER_SUBMISSION = 10;
export const MAX_REVIEW_TEXT_LENGTH = 2000;

const idSegment = z.string().trim().min(1).max(64);

// Mirrors the Node base64 alphabet; the 4-char block rule rejects truncated
// payloads before Buffer.from silently drops the tail.
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

const attachmentItemSchema = z
  .object({
    type: z.enum(ATTACHMENT_TYPES),
    mimeType: z.string().trim().min(3).max(120),
    fileName: z.string().trim().min(1).max(255).optional(),
    durationSeconds: z.number().int().min(1).max(3600).optional(),
    dataBase64: z.string().min(1),
  })
  .refine(
    (value) =>
      BASE64_PATTERN.test(value.dataBase64) && value.dataBase64.length % 4 === 0,
    { message: "dataBase64 must be valid base64.", path: ["dataBase64"] },
  )
  .refine(
    (value) =>
      value.type === "IMAGE"
        ? value.mimeType.startsWith("image/")
        : value.mimeType.startsWith("audio/"),
    {
      message: "mimeType must be image/* for IMAGE and audio/* for VOICE attachments.",
      path: ["mimeType"],
    },
  )
  .refine((value) => value.mimeType.toLowerCase() !== "image/svg+xml", {
    message: "SVG images are not allowed because they can execute scripts.",
    path: ["mimeType"],
  })
  .refine(
    (value) => !(value.type === "IMAGE" && value.durationSeconds !== undefined),
    {
      message: "durationSeconds is only allowed for VOICE attachments.",
      path: ["durationSeconds"],
    },
  );

export const submissionCreateSchema = z
  .object({
    attachments: z.array(attachmentItemSchema).min(1).max(MAX_IMAGES_PER_SUBMISSION + 1),
  })
  .refine(
    (value) =>
      value.attachments.filter((item) => item.type === "VOICE").length <= 1,
    {
      message: "At most one VOICE attachment is allowed per submission.",
      path: ["attachments"],
    },
  )
  .refine(
    (value) =>
      value.attachments.filter((item) => item.type === "IMAGE").length <=
      MAX_IMAGES_PER_SUBMISSION,
    {
      message: `At most ${MAX_IMAGES_PER_SUBMISSION} IMAGE attachments are allowed per submission.`,
      path: ["attachments"],
    },
  );
export type SubmissionCreateInput = z.infer<typeof submissionCreateSchema>;

export const submissionFilterSchema = paginationQuerySchema.extend({
  status: z.enum(REVIEW_STATUSES).optional(),
  courseId: idSegment.optional(),
  userId: idSegment.optional(),
});
export type SubmissionFilterQuery = z.infer<typeof submissionFilterSchema>;

export const submissionIdParamSchema = z.object({ id: idSegment });
export type SubmissionIdParam = z.infer<typeof submissionIdParamSchema>;

export const submissionAttachmentParamSchema = z.object({
  id: idSegment,
  attachmentId: idSegment,
});
export type SubmissionAttachmentParam = z.infer<
  typeof submissionAttachmentParamSchema
>;

export const submissionAssignmentParamSchema = z.object({ id: idSegment });
export type SubmissionAssignmentParam = z.infer<
  typeof submissionAssignmentParamSchema
>;

export const submissionReviewSchema = z.object({
  grade: z
    .number()
    .min(0)
    .max(100)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, {
      message: "grade supports at most two decimal places.",
    }),
  textReview: z.string().trim().min(3).max(MAX_REVIEW_TEXT_LENGTH).nullish(),
});
export type SubmissionReviewInput = z.infer<typeof submissionReviewSchema>;
