import { z } from "zod";

import { paginationQuerySchema } from "../../lib/pagination";

const idSegment = z.string().trim().min(1).max(64);
const choiceItem = z.string().trim().min(1).max(200);

const fields = {
  questionText: z.string().trim().min(3).max(1000),
  choices: z.array(choiceItem).min(2).max(8),
  trueAnswer: choiceItem,
  checkpoint: z.number().int().min(1).max(50),
  isActive: z.boolean(),
};

export function areDistinct(choices: string[]): boolean {
  return new Set(choices).size === choices.length;
}

const distinctChoices = {
  message: "Choices must be distinct.",
  path: ["choices"] as [string],
};

const answerInChoices = {
  message: "trueAnswer must exactly match one of the choices.",
  path: ["trueAnswer"] as [string],
};

export const courseIdParamSchema = z.object({ courseId: idSegment });
export type CourseIdParam = z.infer<typeof courseIdParamSchema>;

export const courseQuestionParamSchema = courseIdParamSchema.extend({
  questionId: idSegment,
});
export type CourseQuestionParam = z.infer<typeof courseQuestionParamSchema>;

export const questionCreateSchema = z
  .object({
    ...fields,
    checkpoint: fields.checkpoint.default(1),
    isActive: fields.isActive.default(true),
  })
  .refine((value) => areDistinct(value.choices), distinctChoices)
  .refine((value) => value.choices.includes(value.trueAnswer), answerInChoices);

export type QuestionCreateInput = z.infer<typeof questionCreateSchema>;

export const questionUpdateSchema = z
  .object(fields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  })
  .refine(
    (value) =>
      value.choices === undefined ||
      value.trueAnswer === undefined ||
      areDistinct(value.choices),
    distinctChoices,
  )
  .refine(
    (value) =>
      value.choices === undefined ||
      value.trueAnswer === undefined ||
      value.choices.includes(value.trueAnswer),
    answerInChoices,
  );

export type QuestionUpdateInput = z.infer<typeof questionUpdateSchema>;

export const questionFilterSchema = paginationQuerySchema.extend({
  checkpoint: z.coerce.number().int().min(1).max(50).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type QuestionFilterQuery = z.infer<typeof questionFilterSchema>;
