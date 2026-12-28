import { Prisma } from "@prisma/client";

import { parseDateOnly, todayUtc } from "../../lib/dates";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { LEARNER_PRISMA_ROLES, isLearnerRole, type ApiRole } from "../../lib/roles";
import { removeStoredFiles } from "../../lib/storage";
import { AppError } from "../../middleware/error";
import { normalizeEmail } from "../../lib/identifiers";
import { hashPassword, normalizePasswordForStorage } from "../../lib/password";
import { autoAssignPathsToUser } from "../learning-paths/auto-assign.service";
import type {
  PromoteStudentInput,
  StudentFilterQuery,
  StudentRoleInput,
} from "./student.schemas";

/** Who may reach the roster: an admin sees every branch, a manager only their own. */
export interface RosterViewer {
  role: ApiRole;
  branchId: string;
}

export const studentSelect = {
  id: true,
  name: true,
  phone: true,
  email: true,
  gender: true,
  status: true,
  /** MANAGER learners are shown as such in the roster and can be switched back. */
  role: true,
  createdAt: true,
  branch: { select: { id: true, name: true } },
  job: { select: { id: true, name: true } },
} as const;

const OPEN_STATUSES = ["NOT_STARTED", "IN_PROGRESS"] as const;

export function studentWhere(filter: StudentFilterQuery): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = { role: { in: [...LEARNER_PRISMA_ROLES] } };

  if (filter.search) {
    where.OR = [
      { name: { contains: filter.search, mode: "insensitive" } },
      { phone: { contains: filter.search } },
    ];
  }
  if (filter.branchId) where.branchId = filter.branchId;
  if (filter.jobId) where.jobId = filter.jobId;
  if (filter.gender) where.gender = filter.gender;
  if (filter.status) where.status = filter.status;

  return where;
}

export async function listStudents(
  filter: StudentFilterQuery,
  viewer: RosterViewer,
) {
  const where = studentWhere(filter);
  if (filter.role === "ADMIN") {
    if (viewer.role !== "ADMIN") {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only administrators can list administrator accounts.",
      );
    }
    where.role = "ADMIN";
  }
  // A manager's roster is their branch; a branchId in the query never widens it.
  if (viewer.role === "MANAGER") where.branchId = viewer.branchId;

  const [total, students] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: studentSelect,
    }),
  ]);

  return { students, meta: buildMeta(total, filter) };
}

export async function activateStudent(id: string) {
  const student = await prisma.user.findUnique({
    where: { id },
    select: { ...studentSelect, status: true },
  });
  if (!student) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  if (student.status === "ACTIVE") {
    throw new AppError(
      409,
      "ACCOUNT_ALREADY_ACTIVE",
      "This account is already active.",
    );
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { status: "ACTIVE" },
    select: studentSelect,
  });

  // Re-activation re-runs auto-assign for learners; assignPathToStudents is
  // idempotent, so courses the learner already has are left untouched and only
  // new ones notify.
  if (isLearnerRole(updated.role)) {
    await autoAssignPathsToUser(updated.id, {
      gender: updated.gender,
      jobId: updated.job.id,
    }).catch((error) => {
      console.error(`[auto-assign] Failed after activating student ${id}:`, error);
    });
  }

  return updated;
}

export async function inactivateStudent(id: string) {
  const student = await prisma.user.findUnique({
    where: { id },
    select: { id: true, status: true },
  });
  if (!student) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  if (student.status === "INACTIVE") {
    throw new AppError(
      409,
      "ACCOUNT_ALREADY_INACTIVE",
      "This account is already inactive.",
    );
  }

  // Assignments and history stay untouched; authenticate re-reads the user on
  // every request, so this also ends any session the learner already has open.
  return prisma.user.update({
    where: { id },
    data: { status: "INACTIVE" },
    select: studentSelect,
  });
}

export async function promoteStudent(id: string, input: PromoteStudentInput) {
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true },
  });
  if (!target) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  if (target.role === "ADMIN") {
    throw new AppError(
      409,
      "USER_ALREADY_ADMIN",
      "This account is already an administrator.",
    );
  }

  const normalizedEmail = normalizeEmail(input.email);

  // User.email is unique, so a lost race falls through to the P2002 handler;
  // this pre-read just gives the common case a clearer message.
  const emailOwner = await prisma.user.findFirst({
    where: {
      email: { equals: normalizedEmail, mode: "insensitive" },
      NOT: { id },
    },
    select: { id: true },
  });
  if (emailOwner) {
    throw new AppError(
      409,
      "EMAIL_IN_USE",
      "Another account already uses this email address.",
    );
  }

  // authenticate rejects non-active accounts, so a promoted INACTIVE/SUSPENDED student would otherwise be an admin who cannot log in.
  return prisma.user.update({
    where: { id },
    data: { role: "ADMIN", status: "ACTIVE", email: normalizedEmail },
    select: studentSelect,
  });
}

/**
 * Move a learner between the student and branch-manager roles. Administrator
 * accounts are out of scope here: they are appointed by `promoteStudent`, and
 * keeping demotion out of this endpoint means one click cannot remove an admin.
 */
export async function setStudentRole(id: string, role: StudentRoleInput["role"]) {
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true },
  });

  if (!target) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  if (target.role === "ADMIN") {
    throw new AppError(
      409,
      "USER_IS_ADMIN",
      "Administrator accounts cannot be changed through this endpoint.",
    );
  }

  return prisma.user.update({
    where: { id },
    data: { role },
    select: studentSelect,
  });
}

export async function deleteStudent(id: string) {
  const student = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      accountRequest: { select: { id: true } },
    },
  });
  if (!student) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  // The rows cascade away with the user; the attachment bytes on disk do not,
  // so their paths are collected first and removed after the commit.
  const attachments = await prisma.courseSubmissionAttachment.findMany({
    where: { submission: { userId: id } },
    select: { filePath: true },
  });

  await prisma.$transaction(async (tx) => {
    // The originating signup request is part of the account's data.
    if (student.accountRequest) {
      await tx.accountRequest.delete({ where: { id: student.accountRequest.id } });
    }
    // Assignments, answers, submissions, path links, stats, performance logs,
    // push subscriptions and reset tokens go with the user via foreign keys.
    await tx.user.delete({ where: { id } });
  });

  // Best-effort; the reconcile script sweeps any orphaned files.
  await removeStoredFiles(attachments.map((attachment) => attachment.filePath));
}

export async function getStudentById(id: string, viewer: RosterViewer) {
  const student = await prisma.user.findUnique({
    where:
      viewer.role === "ADMIN"
        ? { id }
        : { id, role: { in: [...LEARNER_PRISMA_ROLES] } },
    select: { ...studentSelect, branchId: true },
  });
  // An id outside a manager's branch reads as missing, the same as a typo.
  if (!student || (viewer.role === "MANAGER" && student.branchId !== viewer.branchId)) {
    throw new AppError(
      404,
      "STUDENT_NOT_FOUND",
      "The requested student was not found.",
    );
  }

  const [statusRows, overdueCount, submissionTotal, pendingReview, pathLinks] =
    await Promise.all([
      prisma.userCourseAssignment.groupBy({
        by: ["status"],
        where: { user_id: id },
        _count: { _all: true },
      }),
      prisma.userCourseAssignment.count({
        where: {
          user_id: id,
          status: { in: [...OPEN_STATUSES] },
          due_date: { lt: parseDateOnly(todayUtc()) },
        },
      }),
      prisma.courseSubmission.count({ where: { userId: id } }),
      prisma.courseSubmission.count({
        where: { userId: id, status: "NOT_REVIEWED" },
      }),
      prisma.userLearningPath.findMany({
        where: { user_id: id },
        orderBy: [{ assigned_at: "desc" }, { id: "asc" }],
        select: {
          assigned_at: true,
          learningPath: { select: { id: true, name: true } },
        },
      }),
    ]);

  const byStatus: Record<string, number> = {
    NOT_STARTED: 0,
    IN_PROGRESS: 0,
    COMPLETED: 0,
    HIDDEN: 0,
  };
  for (const row of statusRows) byStatus[row.status] = row._count._all;

  return {
    ...student,
    learningPaths: pathLinks.map((link) => ({
      id: link.learningPath.id,
      name: link.learningPath.name,
      assignedAt: link.assigned_at,
    })),
    stats: {
      assignments: {
        total:
          byStatus.NOT_STARTED +
          byStatus.IN_PROGRESS +
          byStatus.COMPLETED +
          byStatus.HIDDEN,
        notStarted: byStatus.NOT_STARTED,
        inProgress: byStatus.IN_PROGRESS,
        completed: byStatus.COMPLETED,
        cancelled: byStatus.HIDDEN,
        overdue: overdueCount,
      },
      submissions: { total: submissionTotal, pendingReview },
    },
  };
}

/**
 * Updates a student's email address.
 */
export async function updateStudentEmail(studentId: string, email: string) {
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: { id: true, role: true, email: true },
  });

  if (!student) {
    throw new AppError(404, "STUDENT_NOT_FOUND", "The student was not found.");
  }

  if (!isLearnerRole(student.role)) {
    throw new AppError(400, "INVALID_ROLE", "Can only update email for learner accounts.");
  }

  const normalizedEmail = normalizeEmail(email);

  // Check if email is already in use
  const existing = await prisma.user.findFirst({
    where: {
      email: { equals: normalizedEmail, mode: "insensitive" },
      id: { not: studentId },
    },
    select: { id: true },
  });

  if (existing) {
    throw new AppError(409, "EMAIL_IN_USE", "This email is already registered to another account.");
  }

  // The pre-check covers the common case with a clear message; the unique
  // index is the real guarantee, so a concurrent write surfaces as P2002
  // instead of a 500.
  try {
    return await prisma.user.update({
      where: { id: studentId },
      data: { email: normalizedEmail },
      select: { id: true, name: true, email: true },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AppError(
        409,
        "EMAIL_IN_USE",
        "This email is already registered to another account.",
      );
    }
    throw error;
  }
}

/**
 * Admin password reset - sets a new password for a user account without
 * requiring a token.
 */
export async function adminResetPassword(userId: string, newPassword: string) {
  const normalizedPassword = normalizePasswordForStorage(newPassword);
  if (normalizedPassword.length < 8 || normalizedPassword.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Password must be between 8 and 128 characters.",
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true },
  });

  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "The user was not found.");
  }

  const passwordHash = await hashPassword(normalizedPassword);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });

  return { success: true, userName: user.name };
}
