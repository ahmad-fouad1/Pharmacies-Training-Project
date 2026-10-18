import { Prisma } from "@prisma/client";

import { env } from "../../config/env";
import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import type {
  SubmissionCreateInput,
  SubmissionFilterQuery,
  SubmissionReviewInput,
} from "./submission.schemas";

function submissionNotFound() {
  return new AppError(
    404,
    "SUBMISSION_NOT_FOUND",
    "The requested submission was not found.",
  );
}

function attachmentNotFound() {
  return new AppError(
    404,
    "ATTACHMENT_NOT_FOUND",
    "The requested attachment was not found in this submission.",
  );
}

type AssignmentForSubmission = {
  id: string;
  user_id: string;
  course_id: string;
  status: string;
};

async function loadOwnAssignment(userId: string, assignmentId: string) {
  const assignment = await prisma.userCourseAssignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, user_id: true, course_id: true, status: true },
  });

  if (!assignment || assignment.user_id !== userId) {
    throw new AppError(
      404,
      "ASSIGNMENT_NOT_FOUND",
      "The requested assignment was not found.",
    );
  }

  return assignment;
}

function assertAssignmentInProgress(
  assignment: AssignmentForSubmission,
  action: string,
) {
  if (assignment.status !== "IN_PROGRESS") {
    throw new AppError(
      409,
      "ASSIGNMENT_NOT_IN_PROGRESS",
      `${action} is only possible while the assignment is IN_PROGRESS (current status: ${assignment.status}).`,
    );
  }
}

const submissionDetailSelect = {
  id: true,
  userId: true,
  courseId: true,
  status: true,
  submittedAt: true,
  user: { select: { id: true, name: true, phone: true } },
  course: { select: { id: true, title: true } },
  attachments: {
    select: {
      id: true,
      type: true,
      fileName: true,
      mimeType: true,
      fileSizeBytes: true,
      durationSeconds: true,
      createdAt: true,
    },
  },
  review: {
    select: { grade: true, textReview: true, createdAt: true, updatedAt: true },
  },
} as const;

type SubmissionDetailRecord = Prisma.CourseSubmissionGetPayload<{
  select: typeof submissionDetailSelect;
}>;

function toAttachmentDto(
  attachment: SubmissionDetailRecord["attachments"][number],
) {
  return { ...attachment };
}

/** Attachment bytes are never part of a DTO; only metadata leaves the service. */
function toSubmissionDto(record: SubmissionDetailRecord) {
  const attachments = [...record.attachments].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );

  return {
    id: record.id,
    courseId: record.courseId,
    status: record.status,
    submittedAt: record.submittedAt,
    attachments: attachments.map(toAttachmentDto),
    review: record.review
      ? {
          grade: record.review.grade.toNumber(),
          textReview: record.review.textReview,
          createdAt: record.review.createdAt,
          updatedAt: record.review.updatedAt,
        }
      : null,
  };
}

async function loadSubmissionDetail(id: string) {
  const submission = await prisma.courseSubmission.findUnique({
    where: { id },
    select: submissionDetailSelect,
  });
  if (!submission) throw submissionNotFound();
  return submission;
}

type PreparedAttachment = {
  id: string;
  type: "IMAGE" | "VOICE";
  fileName: string | null;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  data: Uint8Array<ArrayBuffer>;
};

function prepareAttachments(input: SubmissionCreateInput): PreparedAttachment[] {
  return input.attachments.map((item, index) => {
    // Copy into a plain Uint8Array so Prisma's Bytes typing is satisfied.
    const data = Uint8Array.from(Buffer.from(item.dataBase64, "base64"));

    if (data.length > env.MAX_ATTACHMENT_BYTES) {
      throw new AppError(
        400,
        "ATTACHMENT_TOO_LARGE",
        `attachments.${index} (${item.type}) decodes to ${data.length} bytes, which exceeds the ${env.MAX_ATTACHMENT_BYTES} byte limit.`,
      );
    }

    return {
      id: newId(),
      type: item.type,
      fileName: item.fileName ?? null,
      mimeType: item.mimeType,
      fileSizeBytes: data.length,
      durationSeconds: item.type === "VOICE" ? item.durationSeconds ?? null : null,
      data,
    };
  });
}

// ---------------------------------------------------------------------------
// Student endpoints
// ---------------------------------------------------------------------------

export async function submitMyAssignment(
  userId: string,
  assignmentId: string,
  input: SubmissionCreateInput,
) {
  const assignment = await loadOwnAssignment(userId, assignmentId);
  assertAssignmentInProgress(assignment, "Submitting work");

  const existing = await prisma.courseSubmission.findUnique({
    where: { userId_courseId: { userId, courseId: assignment.course_id } },
    select: { id: true, status: true },
  });

  if (existing?.status === "REVIEWED") {
    throw new AppError(
      409,
      "SUBMISSION_ALREADY_REVIEWED",
      "This submission has been reviewed and can no longer be changed.",
    );
  }

  const prepared = prepareAttachments(input);

  const submissionId = await prisma.$transaction(async (tx) => {
    if (existing) {
      // Replace: the payload is the full desired set of files.
      await tx.courseSubmissionAttachment.deleteMany({
        where: { submissionId: existing.id },
      });
      await tx.courseSubmission.update({
        where: { id: existing.id },
        data: { status: "NOT_REVIEWED", submittedAt: new Date() },
      });
      await tx.courseSubmissionAttachment.createMany({
        data: prepared.map((file) => ({ ...file, submissionId: existing.id })),
      });
      return existing.id;
    }

    const createdId = newId();
    await tx.courseSubmission.create({
      data: {
        id: createdId,
        userId,
        courseId: assignment.course_id,
        status: "NOT_REVIEWED",
      },
    });
    await tx.courseSubmissionAttachment.createMany({
      data: prepared.map((file) => ({ ...file, submissionId: createdId })),
    });
    return createdId;
  });

  return {
    created: existing === null,
    submission: toSubmissionDto(await loadSubmissionDetail(submissionId)),
  };
}

export async function deleteMySubmissionAttachment(
  userId: string,
  assignmentId: string,
  attachmentId: string,
) {
  const assignment = await loadOwnAssignment(userId, assignmentId);
  assertAssignmentInProgress(assignment, "Removing attachments");

  const submission = await prisma.courseSubmission.findUnique({
    where: { userId_courseId: { userId, courseId: assignment.course_id } },
    select: { id: true, status: true },
  });
  if (!submission) throw submissionNotFound();

  if (submission.status !== "NOT_REVIEWED") {
    throw new AppError(
      409,
      "SUBMISSION_ALREADY_REVIEWED",
      "This submission has been reviewed and can no longer be changed.",
    );
  }

  const attachment = await prisma.courseSubmissionAttachment.findFirst({
    where: { id: attachmentId, submissionId: submission.id },
    select: { id: true },
  });
  if (!attachment) throw attachmentNotFound();

  const remaining = await prisma.$transaction(async (tx) => {
    await tx.courseSubmissionAttachment.delete({ where: { id: attachmentId } });

    const count = await tx.courseSubmissionAttachment.count({
      where: { submissionId: submission.id },
    });

    if (count === 0) {
      // A submission always has at least one file; removing the last one
      // removes the empty submission itself.
      await tx.courseSubmission.delete({ where: { id: submission.id } });
      return null;
    }

    await tx.courseSubmission.update({
      where: { id: submission.id },
      data: { submittedAt: new Date() },
    });

    return tx.courseSubmission.findUniqueOrThrow({
      where: { id: submission.id },
      select: submissionDetailSelect,
    });
  });

  return { submission: remaining ? toSubmissionDto(remaining) : null };
}

// ---------------------------------------------------------------------------
// Admin endpoints
// ---------------------------------------------------------------------------

export async function listSubmissions(filter: SubmissionFilterQuery) {
  const where: Prisma.CourseSubmissionWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.courseId) where.courseId = filter.courseId;
  if (filter.userId) where.userId = filter.userId;

  const [total, submissions] = await Promise.all([
    prisma.courseSubmission.count({ where }),
    prisma.courseSubmission.findMany({
      where,
      orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: {
        id: true,
        status: true,
        submittedAt: true,
        user: { select: { id: true, name: true, phone: true } },
        course: { select: { id: true, title: true } },
        attachments: { select: { type: true } },
        review: { select: { grade: true, createdAt: true } },
      },
    }),
  ]);

  return {
    submissions: submissions.map((submission) => ({
      id: submission.id,
      student: submission.user,
      course: submission.course,
      status: submission.status,
      submittedAt: submission.submittedAt,
      imageCount: submission.attachments.filter((a) => a.type === "IMAGE").length,
      voiceCount: submission.attachments.filter((a) => a.type === "VOICE").length,
      review: submission.review
        ? {
            grade: submission.review.grade.toNumber(),
            reviewedAt: submission.review.createdAt,
          }
        : null,
    })),
    meta: buildMeta(total, filter),
  };
}

export async function getSubmissionById(id: string) {
  const submission = await loadSubmissionDetail(id);
  return {
    ...toSubmissionDto(submission),
    student: submission.user,
    course: submission.course,
  };
}

export async function getSubmissionAttachmentForPreview(
  submissionId: string,
  attachmentId: string,
) {
  const submission = await prisma.courseSubmission.findUnique({
    where: { id: submissionId },
    select: { id: true },
  });
  if (!submission) throw submissionNotFound();

  const attachment = await prisma.courseSubmissionAttachment.findFirst({
    where: { id: attachmentId, submissionId },
    select: {
      id: true,
      type: true,
      fileName: true,
      mimeType: true,
      fileSizeBytes: true,
      durationSeconds: true,
      data: true,
    },
  });
  if (!attachment) throw attachmentNotFound();

  return attachment;
}

export async function reviewSubmission(id: string, input: SubmissionReviewInput) {
  const submission = await prisma.courseSubmission.findUnique({
    where: { id },
    select: { id: true, review: { select: { id: true } } },
  });
  if (!submission) throw submissionNotFound();

  const created = submission.review === null;

  await prisma.$transaction(async (tx) => {
    if (created) {
      await tx.submissionReview.create({
        data: {
          id: newId(),
          submissionId: id,
          grade: input.grade,
          textReview: input.textReview ?? null,
        },
      });
    } else {
      // Re-review corrects the grade or note without unlocking the answers.
      await tx.submissionReview.update({
        where: { submissionId: id },
        data: {
          grade: input.grade,
          textReview:
            input.textReview === undefined ? undefined : input.textReview,
        },
      });
    }

    await tx.courseSubmission.update({
      where: { id },
      data: { status: "REVIEWED" },
    });
  });

  return { created, submission: await getSubmissionById(id) };
}
