import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { env } from "../../config/env";
import {
  normalizeEmail,
  normalizeLoginInput,
  stripInvisibleChars,
} from "../../lib/identifiers";
import { signAccessToken } from "../../lib/jwt";
import { buildFrontendUrl, escapeHtml, sendEmail } from "../../lib/mailer";
import {
  hashPassword,
  normalizePasswordForStorage,
  verifyPasswordWithFallback,
} from "../../lib/password";
import { createSecureToken, hashToken } from "../../lib/tokens";
import { prisma } from "../../lib/prisma";
import { toApiRole } from "../../lib/roles";
import { AppError } from "../../middleware/error";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** bcrypt hash of a random placeholder; only ever compared against, never used to log in. */
const DUMMY_PASSWORD_HASH =
  "$2b$12$rnmH87QB3Sh659ChzFIEEuMdZ8g/zmO4gn/Tdxld6T/4Clw8oknoG";

export async function login(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const { identifier } = normalizeLoginInput(input);
  const rawPassword = typeof input.password === "string" ? input.password : "";
  const normalizedPassword = normalizePasswordForStorage(rawPassword);

  if (!identifier || !normalizedPassword) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Identifier and password are required.",
    );
  }

  if (identifier.length > 255) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Identifier must not exceed 255 characters.",
    );
  }

  if (rawPassword.length > 256 || normalizedPassword.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Password must not exceed 128 characters.",
    );
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { phone: { equals: identifier, mode: "insensitive" } },
        { email: { equals: identifier, mode: "insensitive" } },
      ],
    },
  });

  // Always run a bcrypt comparison. Skipping it for unknown accounts would make
  // those responses measurably faster and leak which identifiers are registered.
  const verification = await verifyPasswordWithFallback(
    rawPassword,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );

  // Keep the failure message generic so account existence is not exposed.
  if (!user || !verification.matched) {
    if (env.NODE_ENV !== "test") {
      const rawIdentifier =
        typeof input.identifier === "string"
          ? input.identifier
          : typeof input.phone === "string"
            ? input.phone
            : typeof input.email === "string"
              ? input.email
              : "";
      console.warn("[auth:login] failed", {
        reason: !user ? "USER_NOT_FOUND" : "PASSWORD_MISMATCH",
        identifier,
        userFound: Boolean(user),
        userId: user?.id ?? null,
        userStatus: user?.status ?? null,
        userUpdatedAt: user?.updatedAt ? user.updatedAt.toISOString() : null,
        hashPrefix: user?.passwordHash ? user.passwordHash.slice(0, 7) : null,
        passwordLength: rawPassword.length,
        normalizedPasswordLength: normalizedPassword.length,
        hasOuterWhitespace: rawPassword !== rawPassword.trim(),
        hasInvisibleChars:
          stripInvisibleChars(rawPassword) !== rawPassword ||
          stripInvisibleChars(rawIdentifier) !== rawIdentifier,
        hasNonAsciiDigits: /[\u0660-\u0669\u06F0-\u06F9]/.test(rawPassword),
        hasNonAsciiChars: /[^\x20-\x7E]/.test(normalizedPassword),
      });
    }
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid login credentials.");
  }

  if (user.status !== "ACTIVE") {
    if (env.NODE_ENV !== "test") {
      console.warn("[auth:login] blocked", {
        reason: "ACCOUNT_NOT_ACTIVE",
        userId: user.id,
        userStatus: user.status,
        identifier,
      });
    }
    throw new AppError(
      403,
      "ACCOUNT_NOT_ACTIVE",
      user.status === "SUSPENDED"
        ? "This account is suspended."
        : "This account is inactive.",
    );
  }

  // Self-heal legacy hashes created with Eastern Arabic-Indic digits, invisible
  // BiDi clipboard marks, or accidental outer whitespace so subsequent logins
  // match cleanly on the canonical form without invalidating active sessions.
  if (verification.needsRehash) {
    try {
      const canonicalHash = await hashPassword(verification.canonicalPassword);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: canonicalHash },
      });
    } catch (error) {
      console.error("[auth:login] failed to canonicalize legacy password hash:", error);
    }
  }

  const role = toApiRole(user.role);
  const accessToken = signAccessToken({
    sub: user.id,
    role,
    ver: user.tokenVersion,
  });

  return {
    accessToken,
    tokenType: "Bearer",
    expiresIn: env.JWT_EXPIRES_IN,
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      gender: user.gender,
      role,
      status: user.status,
      branchId: user.branchId,
      jobId: user.jobId,
    },
  };
}

export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      gender: true,
      role: true,
      status: true,
      branchId: true,
      jobId: true,
      createdAt: true,
    },
  });

  if (!user || user.status !== "ACTIVE") {
    throw new AppError(401, "UNAUTHORIZED", "User is inactive or no longer exists.");
  }

  return {
    ...user,
    role: toApiRole(user.role),
  };
}

export async function forgotPassword(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) {
    throw new AppError(400, "VALIDATION_ERROR", "A valid email address is required.");
  }

  const genericResponse = {
    message: "If an active account exists for that email, a reset link will be sent.",
  };

  const user = await prisma.user.findFirst({
    where: {
      email: { equals: email, mode: "insensitive" },
      status: "ACTIVE",
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });

  if (!user?.email) return genericResponse;

  // Invalidate previous outstanding reset tokens before issuing a new one.
  await prisma.passwordResetToken.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { usedAt: new Date() },
  });

  const generated = createSecureToken(30);
  const tokenId = randomUUID();
  await prisma.passwordResetToken.create({
    data: {
      id: tokenId,
      userId: user.id,
      tokenHash: generated.tokenHash,
      expiresAt: generated.expiresAt,
    },
  });

  const resetUrl = buildFrontendUrl("/reset-password", generated.rawToken);
  const safeName = escapeHtml(user.name);
  const safeUrl = escapeHtml(resetUrl);

  try {
    await sendEmail({
      to: user.email,
      subject: "إعادة تعيين كلمة المرور",
      text: `مرحبًا ${user.name}،\n\nاستخدم هذا الرابط لإعادة تعيين كلمة المرور خلال 30 دقيقة:\n${resetUrl}\n\nإذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذه الرسالة.`,
      html: `
        <div dir="rtl" lang="ar">
          <p>مرحبًا ${safeName}،</p>
          <p>استخدم الرابط أدناه لإعادة تعيين كلمة المرور خلال 30 دقيقة.</p>
          <p><a href="${safeUrl}">إعادة تعيين كلمة المرور</a></p>
          <p>إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذه الرسالة.</p>
        </div>
      `,
    });
  } catch (error) {
    await prisma.passwordResetToken.updateMany({
      where: { id: tokenId, usedAt: null },
      data: { usedAt: new Date() },
    }).catch(() => undefined);
    console.error("Password reset email could not be sent:", error);
  }

  return genericResponse;
}

export async function resetPassword(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const token = stripInvisibleChars(requiredString(input.token)).trim();
  const rawPassword = typeof input.password === "string" ? input.password : "";
  const rawConfirmPassword =
    typeof input.confirmPassword === "string" ? input.confirmPassword : "";
  const password = normalizePasswordForStorage(rawPassword);
  const confirmPassword = normalizePasswordForStorage(rawConfirmPassword);

  if (!token || !password || !confirmPassword) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "token, password and confirmPassword are required.",
    );
  }

  if (password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Password must be between 8 and 128 characters long.",
    );
  }

  if (password !== confirmPassword) {
    throw new AppError(400, "PASSWORD_MISMATCH", "Passwords do not match.");
  }

  const now = new Date();
  const tokenRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
      user: { select: { status: true } },
    },
  });

  if (!tokenRecord || tokenRecord.usedAt || tokenRecord.expiresAt <= now) {
    throw new AppError(
      410,
      "RESET_TOKEN_INVALID_OR_EXPIRED",
      "This password reset link is invalid, expired, or already used.",
    );
  }

  if (tokenRecord.user.status !== "ACTIVE") {
    throw new AppError(
      410,
      "RESET_TOKEN_INVALID_OR_EXPIRED",
      "This password reset link is invalid, expired, or already used.",
    );
  }

  const passwordHash = await hashPassword(password);

  try {
    await prisma.$transaction(async (tx) => {
      const consume = await tx.passwordResetToken.updateMany({
        where: {
          id: tokenRecord.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (consume.count !== 1) {
        throw new AppError(
          410,
          "RESET_TOKEN_INVALID_OR_EXPIRED",
          "This password reset link is invalid, expired, or already used.",
        );
      }

      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });

      // Invalidate any other reset links issued for the account.
      await tx.passwordResetToken.updateMany({
        where: {
          userId: tokenRecord.userId,
          usedAt: null,
        },
        data: { usedAt: now },
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      throw new AppError(410, "RESET_TOKEN_INVALID_OR_EXPIRED", "Reset token is no longer valid.");
    }
    throw error;
  }

  return { message: "Password has been reset successfully." };
}

export async function directResetPassword(input: unknown) {
  if (!isObject(input)) {
    throw new AppError(400, "VALIDATION_ERROR", "Request body must be an object.");
  }

  const { identifier } = normalizeLoginInput(input);
  const rawPassword = typeof input.password === "string" ? input.password : "";
  const rawConfirmPassword =
    typeof input.confirmPassword === "string" ? input.confirmPassword : "";
  const password = normalizePasswordForStorage(rawPassword);
  const confirmPassword = normalizePasswordForStorage(rawConfirmPassword);

  if (!identifier || !password || !confirmPassword) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "identifier, password and confirmPassword are required.",
    );
  }

  if (identifier.length > 255) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Identifier must not exceed 255 characters.",
    );
  }

  if (rawPassword.length > 256 || password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Password must be between 8 and 128 characters long.",
    );
  }

  if (password !== confirmPassword) {
    throw new AppError(400, "PASSWORD_MISMATCH", "Passwords do not match.");
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { phone: { equals: identifier, mode: "insensitive" } },
        { email: { equals: identifier, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      role: true,
      status: true,
    },
  });

  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "No account found for this identifier.");
  }

  if (user.role === "ADMIN") {
    throw new AppError(
      403,
      "ADMIN_RESET_NOT_ALLOWED",
      "Admin accounts cannot use direct password reset.",
    );
  }

  if (user.status !== "ACTIVE") {
    throw new AppError(
      403,
      "ACCOUNT_NOT_ACTIVE",
      user.status === "SUSPENDED"
        ? "This account is suspended."
        : "This account is inactive.",
    );
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: user.id,
        usedAt: null,
      },
      data: { usedAt: now },
    });
  });

  return { message: "Password has been reset successfully." };
}
