import { randomUUID } from "node:crypto";
import type { Gender } from "@prisma/client";

import { env } from "../../config/env";
import { sendEmail, escapeHtml } from "../../lib/mailer";
import { hashPassword } from "../../lib/password";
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
  return typeof value === "string" ? value.trim() : "";
}

export async function createUser(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const name = stringField(input.name);
  const phone = stringField(input.phone);
  const password = typeof input.password === "string" ? input.password : "";
  const branchId = stringField(input.branchId);
  const jobId = stringField(input.jobId);
  const gender = input.gender;

  if (!name) {
    throw new AppError(400, "VALIDATION_ERROR", "Name is required.");
  }

  if (!/^0\d{10}$/.test(phone)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Phone number must contain exactly 11 digits and start with 0.",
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
    prisma.user.findUnique({ where: { phone }, select: { id: true } }),
    prisma.accountRequest.findFirst({
      where: { phone, status: "PENDING_APPROVAL" },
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

  const request = await prisma.accountRequest.create({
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

  // Registration succeeds even when the SMTP service is temporarily down.
  let notification;
  try {
    notification = await notifyActiveAdmins(request);
  } catch (error) {
    console.error("Administrator account notification failed:", error);
    notification = {
      sent: false,
      sentCount: 0,
      recipientCount: 0,
      warning:
        "The account request was filed, but the administrator notification could not be sent.",
    };
  }

  return { request, notification };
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

async function notifyActiveAdmins(request: { name: string; phone: string }) {
  const admins = await prisma.user.findMany({
    where: {
      role: "ADMIN",
      status: "ACTIVE",
      email: { not: null },
    },
    select: { email: true },
  });

  const recipients = [
    ...new Set(
      admins
        .map((admin) => admin.email)
        .filter((email): email is string => Boolean(email?.trim())),
    ),
  ];

  if (recipients.length === 0) {
    return {
      sent: false,
      sentCount: 0,
      recipientCount: 0,
      warning: "No active administrator email address is configured.",
    };
  }

  const reviewUrl = new URL("/admin/account-requests", env.FRONTEND_BASE_URL).toString();
  const safeName = escapeHtml(request.name);
  const safePhone = escapeHtml(request.phone);
  const safeUrl = escapeHtml(reviewUrl);
  const subject = "طلب حساب متدرّب جديد بانتظار الموافقة";
  const text = [
    "يوجد طلب تسجيل حساب متدرّب جديد بانتظار الموافقة.",
    `الاسم: ${request.name}`,
    `رقم الهاتف: ${request.phone}`,
    `صفحة طلبات إنشاء الحسابات: ${reviewUrl}`,
    "فتح الرابط لا يعني الموافقة على الطلب.",
  ].join("\n");
  const html = `
    <div dir="rtl" lang="ar">
      <h2>طلب حساب متدرّب جديد بانتظار الموافقة</h2>
      <p>قام متدرّب بإنشاء حساب وينتظر الموافقة عليه.</p>
      <p><strong>الاسم:</strong> ${safeName}</p>
      <p><strong>رقم الهاتف:</strong> ${safePhone}</p>
      <p><a href="${safeUrl}">فتح طلبات إنشاء الحسابات</a></p>
      <p>فتح هذا الرابط لا يعني الموافقة على الطلب.</p>
    </div>
  `;

  const results = await Promise.allSettled(
    recipients.map((to) => sendEmail({ to, subject, text, html })),
  );
  const sentCount = results.filter((result) => result.status === "fulfilled").length;

  if (sentCount !== recipients.length) {
    console.error(
      "Some administrator notification emails failed:",
      results
        .filter((result): result is PromiseRejectedResult => result.status === "rejected")
        .map((result) => result.reason),
    );
  }

  return {
    sent: sentCount > 0,
    sentCount,
    recipientCount: recipients.length,
    ...(sentCount === 0
      ? { warning: "Email notification failed for all administrators." }
      : {}),
  };
}
