import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import { autoAssignPathsToUser, findMatchingAutoPaths } from "../learning-paths/auto-assign.service";
import type { AccountRequestFilterQuery } from "./account-request.schemas";

const requestSelect = {
  id: true,
  name: true,
  phone: true,
  gender: true,
  status: true,
  requestedAt: true,
  branch: { select: { id: true, name: true } },
  job: { select: { id: true, name: true } },
} as const;

const createdUserSelect = {
  id: true,
  name: true,
  phone: true,
  email: true,
  gender: true,
  status: true,
  createdAt: true,
  role: true,
  branch: { select: { id: true, name: true } },
  job: { select: { id: true, name: true } },
} as const;

export async function listAccountRequests(filter: AccountRequestFilterQuery) {
  const where: Prisma.AccountRequestWhereInput = filter.status
    ? { status: filter.status }
    : {};

  const [total, requests] = await Promise.all([
    prisma.accountRequest.count({ where }),
    prisma.accountRequest.findMany({
      where,
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: requestSelect,
    }),
  ]);

  return { requests, meta: buildMeta(total, filter) };
}

export async function previewAccountRequestAutoAssign(id: string) {
  const request = await prisma.accountRequest.findUnique({
    where: { id },
    select: { id: true, name: true, gender: true, jobId: true, status: true },
  });
  if (!request) {
    throw new AppError(
      404,
      "ACCOUNT_REQUEST_NOT_FOUND",
      "The requested account request was not found.",
    );
  }
  if (request.status !== "PENDING_APPROVAL") {
    throw new AppError(
      409,
      "ACCOUNT_REQUEST_NOT_PENDING",
      `This account request is ${request.status}, so it cannot be previewed.`,
    );
  }

  const paths = await findMatchingAutoPaths({ gender: request.gender, jobId: request.jobId });
  return { requestName: request.name, paths };
}

export async function approveAccountRequest(id: string, pathIds?: string[]) {
  const request = await prisma.accountRequest.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      phone: true,
      gender: true,
      status: true,
      branchId: true,
      jobId: true,
      passwordHash: true,
    },
  });
  if (!request) {
    throw new AppError(
      404,
      "ACCOUNT_REQUEST_NOT_FOUND",
      "The requested account request was not found.",
    );
  }

  if (request.status !== "PENDING_APPROVAL") {
    throw new AppError(
      409,
      "ACCOUNT_REQUEST_NOT_PENDING",
      `This account request is ${request.status}, so it cannot be approved.`,
    );
  }

  let user;
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: randomUUID(),
          name: request.name,
          passwordHash: request.passwordHash,
          phone: request.phone,
          gender: request.gender,
          branchId: request.branchId,
          jobId: request.jobId,
          role: "STUDENT",
          status: "ACTIVE",
        },
        select: createdUserSelect,
      });
      await tx.accountRequest.delete({ where: { id: request.id } });
      return created;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AppError(
        409,
        "ACCOUNT_ALREADY_EXISTS",
        "An account with this phone number already exists.",
      );
    }
    throw error;
  }

  const autoAssignedPaths = await autoAssignPathsToUser(
    user.id,
    { gender: request.gender, jobId: request.jobId },
    pathIds,
  ).catch((error) => {
    console.error(`[auto-assign] Failed after approving request ${id}:`, error);
    return [];
  });

  return { user, autoAssignedPaths };
}
