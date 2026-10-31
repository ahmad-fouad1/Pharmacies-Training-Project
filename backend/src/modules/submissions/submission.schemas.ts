import { z } from "zod";

import { paginationQuerySchema } from "../../lib/pagination";

export const ATTACHMENT_TYPES = ["IMAGE", "VOICE"] as const;
export const REVIEW_STATUSES = ["NOT_REVIEWED", "REVIEWED"] as const;
export const MAX_IMAGES_PER_SUBMISSION = 10;
export const MAX_VOICE_PER_SUBMISSION = 1;
export const MAX_REVIEW_TEXT_LENGTH = 2000;

/**
 * The one upload budget for the whole feature: every file in a submission, plus
 * the files already stored for it, must fit inside this many bytes. Multer
 * applies it per file while the request streams, and `submitMyAssignment`
 * applies it to the combined total before anything is written.
 */
export const MAX_SUBMISSION_BYTES = 5 * 1024 * 1024;

/** Multipart field names: the field name carries the attachment type. */
export const IMAGE_FIELD = "images";
export const VOICE_FIELD = "voice";

export function formatSizeLimit(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

const idSegment = z.string().trim().min(1).max(64);

// Multipart text fields always arrive as strings.
export const submissionUploadBodySchema = z.object({
  voiceDurationSeconds: z
    .string()
    .trim()
    .regex(/^\d+$/, "voiceDurationSeconds must be a whole number of seconds.")
    .refine(
      (value) => Number(value) >= 1 && Number(value) <= 3600,
      "voiceDurationSeconds must be between 1 and 3600 seconds.",
    )
    .optional(),
});
export type SubmissionUploadBody = z.infer<typeof submissionUploadBodySchema>;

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

/** Stands alone for `GET /me/submissions/attachments/:attachmentId/preview`. */
export const submissionAttachmentIdParamSchema = z.object({
  attachmentId: idSegment,
});
export type SubmissionAttachmentIdParam = z.infer<
  typeof submissionAttachmentIdParamSchema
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
