import { z } from "zod";

import { paginationQuerySchema } from "../../lib/pagination";

export const COURSE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;

const fields = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(2000).nullish(),
  thumbnailUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\/\S+$/, "Must be an http(s) URL")
    .nullish(),
  videoUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\/\S+$/, "Must be an http(s) URL")
    .nullish(),
  videoDuration: z
    .number()
    .int()
    .min(0)
    .max(86_400)
    .nullish()
    .describe("Total video length in seconds"),
  defaultDurationDays: z.number().int().min(1).max(365),
  status: z.enum(COURSE_STATUSES),
};

export const courseCreateSchema = z.object({
  ...fields,
  defaultDurationDays: fields.defaultDurationDays.default(1),
  status: fields.status.default("DRAFT"),
});

export type CourseCreateInput = z.infer<typeof courseCreateSchema>;

// `.partial()` intentionally keeps defaults out: an absent key must mean
// "leave unchanged", never "apply the create default".
export const courseUpdateSchema = z
  .object(fields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export type CourseUpdateInput = z.infer<typeof courseUpdateSchema>;

export const courseFilterSchema = paginationQuerySchema.extend({
  status: z.enum(COURSE_STATUSES).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export type CourseFilterQuery = z.infer<typeof courseFilterSchema>;
