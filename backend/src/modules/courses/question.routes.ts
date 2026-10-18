import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  courseIdParamSchema,
  courseQuestionParamSchema,
  questionCreateSchema,
  questionFilterSchema,
  questionUpdateSchema,
  type CourseIdParam,
  type CourseQuestionParam,
  type QuestionCreateInput,
  type QuestionFilterQuery,
  type QuestionUpdateInput,
} from "./question.schemas";
import {
  createQuestion,
  deleteQuestion,
  listQuestions,
  updateQuestion,
} from "./question.service";

export const questionRouter = Router();

// Mounted on the same /api/v1/courses prefix as courseRouter; it authenticates
// itself so it can never be exposed without the ADMIN guard.
questionRouter.use(authenticate, requireRole("ADMIN"));

// POST /api/v1/courses/:courseId/questions
questionRouter.post(
  "/:courseId/questions",
  validate({ params: courseIdParamSchema, body: questionCreateSchema }),
  async (req, res) => {
    const { courseId } = readValidated<CourseIdParam>(req, "params");
    const question = await createQuestion(
      courseId,
      readValidated<QuestionCreateInput>(req, "body"),
    );
    return res.status(201).json({ question });
  },
);

// GET /api/v1/courses/:courseId/questions?checkpoint=&isActive=&page=&pageSize=
questionRouter.get(
  "/:courseId/questions",
  validate({ params: courseIdParamSchema, query: questionFilterSchema }),
  async (req, res) => {
    const { courseId } = readValidated<CourseIdParam>(req, "params");
    const result = await listQuestions(
      courseId,
      readValidated<QuestionFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// PATCH /api/v1/courses/:courseId/questions/:questionId
questionRouter.patch(
  "/:courseId/questions/:questionId",
  validate({
    params: courseQuestionParamSchema,
    body: questionUpdateSchema,
  }),
  async (req, res) => {
    const { courseId, questionId } = readValidated<CourseQuestionParam>(req, "params");
    const question = await updateQuestion(
      courseId,
      questionId,
      readValidated<QuestionUpdateInput>(req, "body"),
    );
    return res.status(200).json({ question });
  },
);

// DELETE /api/v1/courses/:courseId/questions/:questionId
questionRouter.delete(
  "/:courseId/questions/:questionId",
  validate({ params: courseQuestionParamSchema }),
  async (req, res) => {
    const { courseId, questionId } = readValidated<CourseQuestionParam>(req, "params");
    await deleteQuestion(courseId, questionId);
    return res.status(204).send();
  },
);
