import { z } from "zod";

import { dateOnlySchema } from "../../lib/dates";
import { idParamSchema } from "../../lib/ids";
import { paginationQuerySchema } from "../../lib/pagination";

export const MAX_COURSES_PER_PATH = 50;
export const MAX_ASSIGN_BATCH_SIZE = 100;
export const MAX_PATH_COURSE_DURATION_DAYS = 365;
export const MAX_FILTER_VALUES = 50;
export const MAX_AUTO_RULES_PER_PATH = 20;

const nameField = z.string().trim().min(3).max(120);
const idField = z.string().trim().min(1).max(64);
const durationDaysField = z.number().int().min(1).max(MAX_PATH_COURSE_DURATION_DAYS);
const filterNameField = z.string().trim().min(1).max(120);

export const pathAutoRuleSchema = z.object({
  kind: z.enum(["GENDER", "JOB"]),
  value: idField,
});
export type PathAutoRuleInput = z.infer<typeof pathAutoRuleSchema>;

/**
 * Rules are OR-ed: a learner matches when any rule matches. `enabled` with an
 * empty `rules` list means the path is assigned to every new learner.
 */
export const pathAutoAssignSchema = z.object({
  enabled: z.boolean(),
  rules: z
    .array(pathAutoRuleSchema)
    .max(MAX_AUTO_RULES_PER_PATH)
    .refine(
      (rules) => new Set(rules.map((rule) => `${rule.kind}:${rule.value}`)).size === rules.length,
      { message: "autoAssign.rules entries must be unique." },
    ),
});
export type PathAutoAssignInput = z.infer<typeof pathAutoAssignSchema>;

export const pathCreateSchema = z.object({
  name: nameField,
  autoAssign: pathAutoAssignSchema.optional(),
});
export type PathCreateInput = z.infer<typeof pathCreateSchema>;

export const pathUpdateSchema = z
  .object({ name: nameField, autoAssign: pathAutoAssignSchema })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });
export type PathUpdateInput = z.infer<typeof pathUpdateSchema>;

export const pathFilterSchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
});
export type PathFilterQuery = z.infer<typeof pathFilterSchema>;

const pathCourseEntrySchema = z.object({
  courseId: idField,
  // Omit to keep the current override; null clears it; a number sets it.
  durationDays: durationDaysField.nullable().optional(),
});

export const setPathCoursesSchema = z.object({
  courses: z
    .array(pathCourseEntrySchema)
    .max(MAX_COURSES_PER_PATH)
    .refine(
      (entries) =>
        new Set(entries.map((entry) => entry.courseId)).size === entries.length,
      { message: "courses[].courseId must be unique." },
    ),
});
export type SetPathCoursesInput = z.infer<typeof setPathCoursesSchema>;

export const assignPathSchema = z.object({
  userIds: z
    .array(idField)
    .min(1)
    .max(MAX_ASSIGN_BATCH_SIZE)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "userIds must be unique.",
    }),
  startDate: dateOnlySchema.optional(),
});
export type AssignPathInput = z.infer<typeof assignPathSchema>;

export const assignBySchema = z
  .object({
    learningPathId: idField,
    gender: z.enum(["MALE", "FEMALE"]).optional(),
    jobNames: z.array(filterNameField).min(1).max(MAX_FILTER_VALUES).optional(),
    branchNames: z.array(filterNameField).min(1).max(MAX_FILTER_VALUES).optional(),
    startDate: dateOnlySchema.optional(),
  })
  .refine(
    (value) =>
      value.gender !== undefined ||
      value.jobNames !== undefined ||
      value.branchNames !== undefined,
    { message: "Provide at least one filter: gender, jobNames, or branchNames." },
  );
export type AssignByInput = z.infer<typeof assignBySchema>;

export const pathIdParamSchema = idParamSchema.extend({
  id: z.string().trim().min(1).max(64),
});
export type PathIdParam = z.infer<typeof pathIdParamSchema>;
