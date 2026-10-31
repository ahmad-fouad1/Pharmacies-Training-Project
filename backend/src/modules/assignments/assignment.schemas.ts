import { z } from "zod";

import { dateOnlySchema } from "../../lib/dates";
import { paginationQuerySchema } from "../../lib/pagination";

export const ASSIGNMENT_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
] as const;
export const MAX_ASSIGNMENT_DURATION_DAYS = 365;

const idSegment = z.string().trim().min(1).max(64);
const durationDaysField = z.number().int().min(1).max(MAX_ASSIGNMENT_DURATION_DAYS);

const mutuallyExclusiveSchedule = {
  message: "Provide either durationDays or dueDate, not both.",
  path: ["dueDate"] as [string],
};

export const assignmentCreateSchema = z
  .object({
    userId: idSegment,
    courseId: idSegment,
    durationDays: durationDaysField.optional(),
    startDate: dateOnlySchema.optional(),
    dueDate: dateOnlySchema.optional(),
    skipping: z.enum(["ALLOWED", "NOT_ALLOWED"]).optional(),
  })
  .refine(
    (value) => !(value.durationDays !== undefined && value.dueDate !== undefined),
    mutuallyExclusiveSchedule,
  );
export type AssignmentCreateInput = z.infer<typeof assignmentCreateSchema>;

const MAX_FILTER_VALUES = 50;
const filterNameField = z.string().trim().min(1).max(120);

export const courseAssignBySchema = z
  .object({
    courseId: idSegment,
    gender: z.enum(["MALE", "FEMALE"]).optional(),
    jobNames: z.array(filterNameField).min(1).max(MAX_FILTER_VALUES).optional(),
    branchNames: z.array(filterNameField).min(1).max(MAX_FILTER_VALUES).optional(),
    startDate: dateOnlySchema.optional(),
    durationDays: durationDaysField.optional(),
    dueDate: dateOnlySchema.optional(),
  })
  .refine(
    (value) =>
      value.gender !== undefined ||
      value.jobNames !== undefined ||
      value.branchNames !== undefined,
    { message: "Provide at least one filter: gender, jobNames, or branchNames." },
  )
  .refine(
    (value) => !(value.durationDays !== undefined && value.dueDate !== undefined),
    mutuallyExclusiveSchedule,
  );
export type CourseAssignByInput = z.infer<typeof courseAssignBySchema>;

export const assignmentFilterSchema = paginationQuerySchema.extend({
  userId: idSegment.optional(),
  courseId: idSegment.optional(),
  status: z.enum(ASSIGNMENT_STATUSES).optional(),
  overdue: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type AssignmentFilterQuery = z.infer<typeof assignmentFilterSchema>;

export const assignmentUpdateSchema = z
  .object({
    status: z.enum(ASSIGNMENT_STATUSES).optional(),
    durationDays: durationDaysField.optional(),
    startDate: dateOnlySchema.optional(),
    dueDate: dateOnlySchema.optional(),
    skipping: z.enum(["ALLOWED", "NOT_ALLOWED"]).optional(),
    hidden: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  })
  .refine(
    (value) => !(value.durationDays !== undefined && value.dueDate !== undefined),
    mutuallyExclusiveSchedule,
  );
export type AssignmentUpdateInput = z.infer<typeof assignmentUpdateSchema>;

export const assignmentIdParamSchema = z.object({ id: idSegment });
export type AssignmentIdParam = z.infer<typeof assignmentIdParamSchema>;

export const assignmentQuestionParamSchema = z.object({
  id: idSegment,
  questionId: idSegment,
});
export type AssignmentQuestionParam = z.infer<typeof assignmentQuestionParamSchema>;

export const myAssignmentFilterSchema = paginationQuerySchema.extend({
  status: z.enum(ASSIGNMENT_STATUSES).optional(),
});
export type MyAssignmentFilterQuery = z.infer<typeof myAssignmentFilterSchema>;

export const assignmentQuestionsQuerySchema = z.object({
  checkpoint: z.coerce.number().int().min(1).max(50).optional(),
});
export type AssignmentQuestionsQuery = z.infer<typeof assignmentQuestionsQuerySchema>;

export const answerSubmissionSchema = z.object({
  selectedAnswer: z.string().trim().min(1).max(200),
  attemptNumber: z.number().int().min(1).max(2).optional(),
  timeToAnswer: z.number().int().min(0).max(45).optional(),
});
export type AnswerSubmissionInput = z.infer<typeof answerSubmissionSchema>;
