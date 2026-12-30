import { randomUUID } from "node:crypto";
import type { Gender } from "@prisma/client";

import { normalizePhone, stripInvisibleChars } from "../../lib/identifiers";
import { hashPassword, normalizePasswordForStorage } from "../../lib/password";
import { prisma } from "../../lib/prisma";
import type { ApiRole } from "../../lib/roles";
import { isLearnerRole } from "../../lib/roles";
import { AppError } from "../../middleware/error";
import { getMyDashboard } from "../assignments/assignment.service";
import { getUserLearningStats } from "../learning-stats/learning-stats.service";
import { studentSelect } from "../students/student.service";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(value: unknown): string {
  return typeof value === "string" ? stripInvisibleChars(value).trim() : "";
}

export async function createUser(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const name = stringField(input.name);
  const phone = normalizePhone(input.phone);
  const rawPassword = typeof input.password === "string" ? input.password : "";
  const password = normalizePasswordForStorage(rawPassword);
  const branchId = stringField(input.branchId);
  const jobId = stringField(input.jobId);
  const gender = input.gender;

  if (!name) {
    throw new AppError(400, "VALIDATION_ERROR", "Name is required.");
  }

  if (!phone || phone.length > 255) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Phone or account identifier is required.",
    );
  }

  if (password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Password must be between 8 and 128 characters long.",
    );
  }

  if (gender !== "MALE" && gender !== "FEMALE") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      'Gender must be either "MALE" or "FEMALE".',
    );
  }

  if (!branchId || !jobId) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "branchId and jobId are required.",
    );
  }

  const [branch, job, existingUser, pendingRequest] = await Promise.all([
    prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } }),
    prisma.job.findUnique({ where: { id: jobId }, select: { id: true } }),
    prisma.user.findFirst({
      where: {
        OR: [
          { phone: { equals: phone, mode: "insensitive" } },
          { email: { equals: phone, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    }),
    prisma.accountRequest.findFirst({
      where: { phone: { equals: phone, mode: "insensitive" }, status: "PENDING_APPROVAL" },
      select: { id: true },
    }),
  ]);

  if (!branch) {
    throw new AppError(404, "BRANCH_NOT_FOUND", "The selected branch was not found.");
  }
  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "The selected job was not found.");
  }
  if (existingUser || pendingRequest) {
    throw new AppError(
      409,
      "ACCOUNT_ALREADY_EXISTS",
      "An account with this phone number already exists, or a signup request with it is already pending.",
    );
  }

  const passwordHash = await hashPassword(password);
  const lockKey = phone.toLowerCase();

  const request = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const [txExistingUser, txPendingRequest] = await Promise.all([
      tx.user.findFirst({
        where: {
          OR: [
            { phone: { equals: phone, mode: "insensitive" } },
            { email: { equals: phone, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      }),
      tx.accountRequest.findFirst({
        where: { phone: { equals: phone, mode: "insensitive" }, status: "PENDING_APPROVAL" },
        select: { id: true },
      }),
    ]);

    if (txExistingUser || txPendingRequest) {
      throw new AppError(
        409,
        "ACCOUNT_ALREADY_EXISTS",
        "An account with this phone number already exists, or a signup request with it is already pending.",
      );
    }

    return tx.accountRequest.create({
      data: {
        id: randomUUID(),
        name,
        phone,
        gender: gender as Gender,
        branchId,
        jobId,
        status: "PENDING_APPROVAL",
        passwordHash,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        gender: true,
        status: true,
        requestedAt: true,
        branch: { select: { id: true, name: true } },
        job: { select: { id: true, name: true } },
      },
    });
  });

  return { request };
}

/**
 * One learner's statistics page as another account sees it. The dashboard and the
 * stats come from the same services the `/me` routes use, so the score and rank
 * arithmetic is never forked for the viewer.
 */
export async function getUserProfile(
  id: string,
  viewer: { role: ApiRole; branchId: string },
) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { ...studentSelect, branchId: true },
  });

  // A manager is pinned to their own branch, and an id outside it is reported as
  // missing rather than forbidden so the response leaks nothing about other branches.
  if (
    !user ||
    !isLearnerRole(user.role) ||
    (viewer.role === "MANAGER" && user.branchId !== viewer.branchId)
  ) {
    throw new AppError(404, "USER_NOT_FOUND", "The requested learner was not found.");
  }

  const [dashboard, stats] = await Promise.all([
    getMyDashboard(id),
    getUserLearningStats(id),
  ]);

  return { user, dashboard, stats };
}
