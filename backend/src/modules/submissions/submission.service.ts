import { Prisma } from "@prisma/client";

import { addDays, parseDateOnly, todayUtc } from "../../lib/dates";
import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import {
  commitStagedUpload,
  inspectStagedUpload,
  relativeSubmissionDir,
  removeStoredFiles,
  toAbsolutePath,
} from "../../lib/storage";
import { AppError } from "../../middleware/error";
import { reverseCourseCompletion } from "../learning-stats/learning-stats.service";
import { sendPushNotification } from "../notifications/notifications.service";
import type {
  SubmissionFilterQuery,
  SubmissionReviewInput,
} from "./submission.schemas";
import {
  MAX_SUBMISSION_BYTES,
  MAX_IMAGES_PER_SUBMISSION,
  MAX_VOICE_PER_SUBMISSION,
  formatSizeLimit,
} from "./submission.schemas";

/** One file as multer left it in the staging area, before any of it is stored. */
export type UploadedAttachment = {
  type: "IMAGE" | "VOICE";
  fileName: string | null;
  mimeType: string;
  durationSeconds: number | null;
  /** Absolute path of the staged file multer wrote; never a client-supplied name. */
  stagingPath: string;
  sizeBytes: number;
};

/** An attachment plus the resolved file, ready to stream. Bytes never enter a DTO. */
export type AttachmentStream = {
  id: string;
  type: string;
  fileName: string | null;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  absolutePath: string;
};

function tooLarge(message: string) {
  return new AppError(413, "ATTACHMENT_TOO_LARGE", message);
}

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

type StoredUpload = {
  attachmentId: string;
  relativePath: string;
  type: "IMAGE" | "VOICE";
  fileName: string | null;
  mimeType: string;
  /** Size read back from disk, not the number the client claimed. */
  fileSizeBytes: number;
  durationSeconds: number | null;
};

function assertUploadCounts(attachments: UploadedAttachment[]) {
  const images = attachments.filter((item) => item.type === "IMAGE").length;
  const voices = attachments.filter((item) => item.type === "VOICE").length;

  if (images > MAX_IMAGES_PER_SUBMISSION) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `At most ${MAX_IMAGES_PER_SUBMISSION} image attachments are allowed per submission.`,
    );
  }
  if (voices > MAX_VOICE_PER_SUBMISSION) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `At most ${MAX_VOICE_PER_SUBMISSION} voice attachment is allowed per submission.`,
    );
  }
}

/**
 * Total the request against what the submission already holds. Because uploads
 * are additive, the budget belongs to the submission rather than to one request,
 * otherwise repeated uploads would grow it without bound.
 */
async function assertWithinSubmissionBudget(
  existingSubmissionId: string | null,
  incomingBytes: number,
) {
  const storedBytes = existingSubmissionId
    ? (
        await prisma.courseSubmissionAttachment.aggregate({
          where: { submissionId: existingSubmissionId },
          _sum: { fileSizeBytes: true },
        })
      )._sum.fileSizeBytes ?? 0
    : 0;

  if (storedBytes + incomingBytes > MAX_SUBMISSION_BYTES) {
    throw tooLarge(
      `Attachments must total at most ${formatSizeLimit(MAX_SUBMISSION_BYTES)} per submission ` +
        `(this submission already stores ${storedBytes} bytes and the upload adds ${incomingBytes}).`,
    );
  }
}

// ---------------------------------------------------------------------------
// Student endpoints
// ---------------------------------------------------------------------------

export async function submitMyAssignment(
  userId: string,
  assignmentId: string,
  attachments: UploadedAttachment[],
) {
  const assignment = await loadOwnAssignment(userId, assignmentId);
  assertAssignmentInProgress(assignment, "Submitting work");

  if (attachments.length === 0) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "A submission needs at least one attachment.",
    );
  }

  const existing = await prisma.courseSubmission.findUnique({
    where: { userId_courseId: { userId, courseId: assignment.course_id } },
    select: {
      id: true,
      status: true,
      attachments: { select: { id: true, type: true, fileSizeBytes: true } },
    },
  });

  if (existing?.status === "REVIEWED") {
    throw new AppError(
      409,
      "SUBMISSION_ALREADY_REVIEWED",
      "This submission has been reviewed and can no longer be changed.",
    );
  }

  const existingImages =
    existing?.attachments.filter((item) => item.type === "IMAGE").length ?? 0;
  const existingVoices =
    existing?.attachments.filter((item) => item.type === "VOICE").length ?? 0;
  const incomingImages = attachments.filter((item) => item.type === "IMAGE").length;

  // The per-request count allows one VOICE, but uploads are additive — without
  // this guard repeated uploads could stack several recordings on one submission.
  if (attachments.some((item) => item.type === "VOICE") && existingVoices > 0) {
    throw new AppError(
      409,
      "VOICE_ALREADY_UPLOADED",
      "A submission holds at most one voice recording. Delete the existing one before uploading another.",
    );
  }

  assertUploadCounts(attachments);
  if (existingImages + incomingImages > MAX_IMAGES_PER_SUBMISSION) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `At most ${MAX_IMAGES_PER_SUBMISSION} image attachments are allowed per submission.`,
    );
  }

  await assertWithinSubmissionBudget(
    existing?.id ?? null,
    attachments.reduce((total, item) => total + item.sizeBytes, 0),
  );

  // Identify every file from its own bytes before the first write happens.
  const inspected = await Promise.all(
    attachments.map(async (attachment) => ({
      attachment,
      attachmentId: newId(),
      inspected: await inspectStagedUpload(
        attachment.stagingPath,
        attachment.type === "VOICE" ? "audio" : "image",
      ),
    })),
  );

  const submissionId = existing?.id ?? newId();

  // Files move first: a row is only ever created for a path that exists. If a
  // later move or the database write fails, the files just stored are removed.
  const stored: StoredUpload[] = [];
  try {
    for (const item of inspected) {
      const relativePath = await commitStagedUpload(
        item.attachment.stagingPath,
        submissionId,
        item.attachmentId,
        item.inspected.extension,
      );
      stored.push({
        attachmentId: item.attachmentId,
        relativePath,
        type: item.attachment.type,
        fileName: item.attachment.fileName,
        mimeType: item.inspected.mimeType,
        fileSizeBytes: item.inspected.sizeBytes,
        durationSeconds:
          item.attachment.type === "VOICE" ? item.attachment.durationSeconds : null,
      });
    }
  } catch (error) {
    await removeStoredFiles(stored.map((item) => item.relativePath));
    throw error;
  }

  const paths = stored.map((item) => item.relativePath);
  const storedBytesToAdd = stored.reduce((total, item) => total + item.fileSizeBytes, 0);
  const storedImagesToAdd = stored.filter((item) => item.type === "IMAGE").length;
  const storedVoicesToAdd = stored.filter((item) => item.type === "VOICE").length;

  try {
    await prisma.$transaction(async (tx) => {
      const txExisting = await tx.courseSubmission.findUnique({
        where: { userId_courseId: { userId, courseId: assignment.course_id } },
        select: {
          id: true,
          status: true,
          attachments: { select: { type: true, fileSizeBytes: true } },
        },
      });

      if (txExisting?.status === "REVIEWED") {
        throw new AppError(
          409,
          "SUBMISSION_ALREADY_REVIEWED",
          "This submission has been reviewed and can no longer be changed.",
        );
      }

      if (!existing && txExisting) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          "A concurrent upload already created this submission. Please retry.",
        );
      }

      const currentAttachments = txExisting?.attachments ?? [];
      const currentImages = currentAttachments.filter((a) => a.type === "IMAGE").length;
      const currentVoices = currentAttachments.filter((a) => a.type === "VOICE").length;
      const currentBytes = currentAttachments.reduce((sum, a) => sum + a.fileSizeBytes, 0);

      if (storedVoicesToAdd > 0 && currentVoices + storedVoicesToAdd > MAX_VOICE_PER_SUBMISSION) {
        throw new AppError(
          409,
          "VOICE_ALREADY_UPLOADED",
          "A submission holds at most one voice recording. Delete the existing one before uploading another.",
        );
      }

      if (currentImages + storedImagesToAdd > MAX_IMAGES_PER_SUBMISSION) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `At most ${MAX_IMAGES_PER_SUBMISSION} image attachments are allowed per submission.`,
        );
      }

      if (currentBytes + storedBytesToAdd > MAX_SUBMISSION_BYTES) {
        throw tooLarge(
          `Attachments must total at most ${formatSizeLimit(MAX_SUBMISSION_BYTES)} per submission ` +
            `(this submission already stores ${currentBytes} bytes and the upload adds ${storedBytesToAdd}).`,
        );
      }

      if (txExisting) {
        // Additive: keep existing attachments and append new ones.
        await tx.courseSubmission.update({
          where: { id: txExisting.id },
          data: { status: "NOT_REVIEWED", submittedAt: new Date() },
        });
      } else {
        await tx.courseSubmission.create({
          data: {
            id: submissionId,
            userId,
            courseId: assignment.course_id,
            status: "NOT_REVIEWED",
          },
        });
      }

      await tx.courseSubmissionAttachment.createMany({
        data: stored.map((file) => ({
          id: file.attachmentId,
          submissionId,
          type: file.type,
          fileName: file.fileName,
          mimeType: file.mimeType,
          fileSizeBytes: file.fileSizeBytes,
          filePath: file.relativePath,
          durationSeconds: file.durationSeconds,
        })),
      });
    });
  } catch (error) {
    await removeStoredFiles(paths);
    throw error;
  }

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
    select: { id: true, filePath: true },
  });
  if (!attachment) throw attachmentNotFound();

  const remaining = await prisma.$transaction(async (tx) => {
    const txSubmission = await tx.courseSubmission.findUnique({
      where: { id: submission.id },
      select: { id: true, status: true },
    });
    if (!txSubmission) throw submissionNotFound();
    if (txSubmission.status !== "NOT_REVIEWED") {
      throw new AppError(
        409,
        "SUBMISSION_ALREADY_REVIEWED",
        "This submission has been reviewed and can no longer be changed.",
      );
    }

    const deleted = await tx.courseSubmissionAttachment.deleteMany({
      where: { id: attachmentId, submissionId: txSubmission.id },
    });
    if (deleted.count === 0) throw attachmentNotFound();

    const count = await tx.courseSubmissionAttachment.count({
      where: { submissionId: txSubmission.id },
    });

    if (count === 0) {
      // A submission always has at least one file; removing the last one
      // removes the empty submission itself.
      await tx.courseSubmission.delete({ where: { id: txSubmission.id } });
      return null;
    }

    await tx.courseSubmission.update({
      where: { id: txSubmission.id },
      data: { submittedAt: new Date() },
    });

    return tx.courseSubmission.findUniqueOrThrow({
      where: { id: txSubmission.id },
      select: submissionDetailSelect,
    });
  });

  // Only after the row is gone: deleting first would leave a reviewable
  // submission pointing at a missing file.
  await removeStoredFiles([attachment.filePath]);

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

const attachmentStreamSelect = {
  id: true,
  submissionId: true,
  type: true,
  fileName: true,
  mimeType: true,
  fileSizeBytes: true,
  durationSeconds: true,
  filePath: true,
} as const;

type AttachmentStreamRecord = Prisma.CourseSubmissionAttachmentGetPayload<{
  select: typeof attachmentStreamSelect;
}>;

/**
 * Turn a stored row into something the route can stream. Two guards matter: the
 * path must resolve inside UPLOAD_DIR (see `toAbsolutePath`), and it must live in
 * the directory of the submission that owns the row, so a rewritten path cannot
 * make one submission serve another's files.
 */
function toAttachmentStream(record: AttachmentStreamRecord): AttachmentStream {
  if (!record.filePath.startsWith(`${relativeSubmissionDir(record.submissionId)}/`)) {
    throw attachmentNotFound();
  }

  return {
    id: record.id,
    type: record.type,
    fileName: record.fileName,
    mimeType: record.mimeType,
    fileSizeBytes: record.fileSizeBytes,
    durationSeconds: record.durationSeconds,
    absolutePath: toAbsolutePath(record.filePath),
  };
}

export async function getSubmissionAttachmentForPreview(
  submissionId: string,
  attachmentId: string,
): Promise<AttachmentStream> {
  const submission = await prisma.courseSubmission.findUnique({
    where: { id: submissionId },
    select: { id: true },
  });
  if (!submission) throw submissionNotFound();

  const attachment = await prisma.courseSubmissionAttachment.findFirst({
    where: { id: attachmentId, submissionId },
    select: attachmentStreamSelect,
  });
  if (!attachment) throw attachmentNotFound();

  return toAttachmentStream(attachment);
}

/** The student version of the preview: the same file, reached through their own account. */
export async function getMySubmissionAttachmentForPreview(
  userId: string,
  attachmentId: string,
): Promise<AttachmentStream> {
  const attachment = await prisma.courseSubmissionAttachment.findFirst({
    where: { id: attachmentId, submission: { userId } },
    select: attachmentStreamSelect,
  });
  if (!attachment) throw attachmentNotFound();

  return toAttachmentStream(attachment);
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

/** Admin triggers a full redo: deletes submission + resets assignment to IN_PROGRESS with fresh schedule. */
export async function redoSubmission(submissionId: string) {
  const submission = await prisma.courseSubmission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      userId: true,
      courseId: true,
      review: { select: { id: true } },
    },
  });

  if (!submission) throw submissionNotFound();

  // Find the assignment for this user and course
  const assignment = await prisma.userCourseAssignment.findFirst({
    where: {
      user_id: submission.userId,
      course_id: submission.courseId,
    },
    select: {
      id: true,
      status: true,
      course: { select: { default_duration_days: true, title: true } },
    },
  });

  if (!assignment) {
    throw new AppError(
      404,
      "ASSIGNMENT_NOT_FOUND",
      "No assignment found for this submission.",
    );
  }

  // Calculate new schedule using course defaults
  const durationDays = assignment.course.default_duration_days;
  const startDate = todayUtc();
  const dueDate = addDays(startDate, durationDays - 1);

  // Delete submission and all related data in a transaction
  const attachmentPaths = await prisma.$transaction(async (tx) => {
    const files = await tx.courseSubmissionAttachment.findMany({
      where: { submissionId: submission.id },
      select: { filePath: true },
    });

    // Delete review first if it exists
    if (submission.review) {
      await tx.submissionReview.delete({
        where: { submissionId: submission.id },
      });
    }

    // Delete all attachments
    await tx.courseSubmissionAttachment.deleteMany({
      where: { submissionId: submission.id },
    });

    // Delete question submissions (answers) for all questions in this course,
    // including any questions that were later deactivated.
    await tx.questionSubmission.deleteMany({
      where: {
        userId: submission.userId,
        questionId: {
          in: (
            await tx.courseQuestion.findMany({
              where: { courseId: submission.courseId },
              select: { id: true },
            })
          ).map((q) => q.id),
        },
      },
    });

    // Delete the course submission itself
    await tx.courseSubmission.delete({
      where: { id: submission.id },
    });

    // Reset the assignment completely; keep a fresh started_at stamp so
    // calculatePerformanceRate remains valid when the learner re-completes.
    await tx.userCourseAssignment.update({
      where: { id: assignment.id },
      data: {
        status: "IN_PROGRESS",
        started_at: new Date(),
        completed_at: null,
        performance_rate: null,
        video_ended_at: null,
        hidden: false,
        skipping: "NOT_ALLOWED",
        start_date: parseDateOnly(startDate),
        due_date: parseDateOnly(dueDate),
        duration_days: durationDays,
      },
    });

    return files.map((file) => file.filePath);
  });

  // The rows are committed, so the files they referenced can go now.
  await removeStoredFiles(attachmentPaths);

  // Reverse the learning stats only when this assignment had been completed.
  if (assignment.status === "COMPLETED") {
    await reverseCourseCompletion(assignment.id);
  }

  try {
    await sendPushNotification(
      submission.userId,
      "مطلوب منك إعادة الكورس",
      `لم يصل أداؤك للمستوى المطلوب في كورس ${assignment.course.title}، لذلك يجب عليك إعادة مشاهدته مرة أخرى، من فضلك.`,
    );
  } catch (error) {
    console.error("[redoSubmission] push notification failed:", error);
  }

  return {
    message: "Submission deleted and assignment reset for redo.",
    assignmentId: assignment.id,
  };
}
