import { Prisma } from "@prisma/client";

import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import { requireCourse } from "./course.service";
import {
  areDistinct,
  type QuestionCreateInput,
  type QuestionFilterQuery,
  type QuestionUpdateInput,
} from "./question.schemas";

const questionSelect = {
  id: true,
  courseId: true,
  questionText: true,
  choices: true,
  trueAnswer: true,
  checkpoint: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type QuestionRecord = Prisma.CourseQuestionGetPayload<{
  select: typeof questionSelect;
}>;

function toQuestionDto(question: QuestionRecord) {
  return { ...question };
}

function questionNotFound() {
  return new AppError(
    404,
    "QUESTION_NOT_FOUND",
    "The requested question was not found in this course.",
  );
}

export async function createQuestion(courseId: string, input: QuestionCreateInput) {
  await requireCourse(courseId);

  return toQuestionDto(
    await prisma.courseQuestion.create({
      data: {
        id: newId(),
        courseId,
        questionText: input.questionText,
        choices: input.choices,
        trueAnswer: input.trueAnswer,
        checkpoint: input.checkpoint,
        isActive: input.isActive,
      },
      select: questionSelect,
    }),
  );
}

export async function listQuestions(courseId: string, filter: QuestionFilterQuery) {
  await requireCourse(courseId);

  const where: Prisma.CourseQuestionWhereInput = { courseId };
  if (filter.checkpoint !== undefined) where.checkpoint = filter.checkpoint;
  if (filter.isActive !== undefined) where.isActive = filter.isActive;

  const [total, questions] = await Promise.all([
    prisma.courseQuestion.count({ where }),
    prisma.courseQuestion.findMany({
      where,
      orderBy: [{ checkpoint: "asc" }, { createdAt: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: { ...questionSelect, _count: { select: { submissions: true } } },
    }),
  ]);

  return {
    questions: questions.map(({ _count, ...record }) => ({
      ...toQuestionDto(record),
      submissionCount: _count.submissions,
    })),
    meta: buildMeta(total, filter),
  };
}

async function loadQuestion(courseId: string, questionId: string) {
  const question = await prisma.courseQuestion.findUnique({
    where: { id: questionId },
    select: { ...questionSelect, _count: { select: { submissions: true } } },
  });

  if (!question || question.courseId !== courseId) {
    throw questionNotFound();
  }

  return question;
}

export async function updateQuestion(
  courseId: string,
  questionId: string,
  patch: QuestionUpdateInput,
) {
  const question = await loadQuestion(courseId, questionId);

  const touchesAnswerKey =
    patch.choices !== undefined || patch.trueAnswer !== undefined;

  if (touchesAnswerKey) {
    const choices = patch.choices ?? question.choices;
    const trueAnswer = patch.trueAnswer ?? question.trueAnswer;

    if (question._count.submissions > 0) {
      throw new AppError(
        409,
        "QUESTION_ALREADY_ANSWERED",
        `${question._count.submissions} student answer(s) exist for this question, so its choices and trueAnswer are frozen. Deactivate it with isActive:false and add a replacement question.`,
      );
    }

    if (!areDistinct(choices)) {
      throw new AppError(400, "VALIDATION_ERROR", "Choices must be distinct.");
    }
    if (!choices.includes(trueAnswer)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "trueAnswer must exactly match one of the choices.",
      );
    }
  }

  const data: Prisma.CourseQuestionUpdateInput = {};
  if (patch.questionText !== undefined) data.questionText = patch.questionText;
  if (patch.choices !== undefined) data.choices = patch.choices;
  if (patch.trueAnswer !== undefined) data.trueAnswer = patch.trueAnswer;
  if (patch.checkpoint !== undefined) data.checkpoint = patch.checkpoint;
  if (patch.isActive !== undefined) data.isActive = patch.isActive;

  return toQuestionDto(
    await prisma.courseQuestion.update({
      where: { id: questionId },
      data,
      select: questionSelect,
    }),
  );
}

export async function deleteQuestion(courseId: string, questionId: string) {
  const question = await loadQuestion(courseId, questionId);

  // CourseQuestion -> QuestionSubmission cascades, so deleting an answered
  // question would erase the answers that drive progress reporting.
  if (question._count.submissions > 0) {
    throw new AppError(
      409,
      "QUESTION_NOT_DELETABLE",
      `This question has ${question._count.submissions} student answer(s). Set isActive:false to retire it instead of deleting.`,
    );
  }

  await prisma.courseQuestion.delete({ where: { id: questionId } });
}
