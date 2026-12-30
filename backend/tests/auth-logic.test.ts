import { INTEGRATION_DATABASE_URL } from "./env-setup";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { after, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { app } from "../src/app";
import { env } from "../src/config/env";
import {
  normalizeEmail,
  normalizeLoginInput,
  normalizePhone,
} from "../src/lib/identifiers";
import { signAccessToken, verifyAccessToken } from "../src/lib/jwt";
import {
  hashPassword,
  normalizePasswordForStorage,
  verifyPasswordWithFallback,
} from "../src/lib/password";
import { prisma } from "../src/lib/prisma";
import { AppError } from "../src/middleware/error";
import { directResetPassword, login } from "../src/modules/auth/auth.service";
import { adminResetPasswordSchema } from "../src/modules/students/student.schemas";
import { createUser } from "../src/modules/users/user.service";

const SKIP_DB = INTEGRATION_DATABASE_URL
  ? false
  : "USE_TEST_DB is not set — integration suite skipped";

describe("JWT helpers", () => {
  it("signs tokens with HS256 and preserves sub, role, and ver", () => {
    const token = signAccessToken({ sub: "user-1", role: "STUDENT", ver: 3 });
    const decodedHeader = jwt.decode(token, { complete: true })?.header;
    assert.equal(decodedHeader?.alg, "HS256");

    const payload = verifyAccessToken(token);
    assert.equal(payload.sub, "user-1");
    assert.equal(payload.role, "STUDENT");
    assert.equal(payload.ver, 3);
  });

  it("rejects tokens signed with a non-HS256 algorithm", () => {
    const token = jwt.sign({ sub: "user-1", role: "ADMIN" }, env.JWT_SECRET, {
      algorithm: "HS512",
    });
    assert.throws(() => verifyAccessToken(token));
  });
});

describe("Identifier normalization (plain text, emails, arbitrary phones, BiDi marks, Arabic digits)", () => {
  it("preserves plain text, emails, and arbitrary phone formats while stripping BiDi marks and converting Arabic/Persian digits", () => {
    assert.equal(normalizePhone("\u202A01012345678\u202C"), "01012345678");
    assert.equal(normalizePhone("\u200E+20 101-234-5678\u200F"), "+20 101-234-5678");
    assert.equal(normalizePhone("+2001012345678"), "+2001012345678");
    assert.equal(normalizePhone("010123456789"), "010123456789");
    assert.equal(normalizePhone("user@pharmacy.com"), "user@pharmacy.com");
    assert.equal(normalizePhone("ahmed_user"), "ahmed_user");
    assert.equal(normalizePhone("٠١٠١٢٣٤٥٦٧٨"), "01012345678");
    assert.equal(normalizePhone("۰۱۰۱۲۳۴۵۶۷۸"), "01012345678");
  });

  it("extracts login identifier from identifier, phone, or email without guessing or rewriting format", () => {
    assert.deepEqual(
      normalizeLoginInput({ identifier: "\u202A01012345678\u202C" }),
      { identifier: "01012345678", phone: "", email: "" },
    );
    assert.deepEqual(
      normalizeLoginInput({ identifier: "  Admin@Pharmacy.COM  " }),
      { identifier: "Admin@Pharmacy.COM", phone: "", email: "" },
    );
    assert.deepEqual(
      normalizeLoginInput({ identifier: "ahmed_user" }),
      { identifier: "ahmed_user", phone: "", email: "" },
    );
    assert.deepEqual(
      normalizeLoginInput({ email: "\u202A01012345678\u202C" }),
      { identifier: "01012345678", phone: "", email: "01012345678" },
    );
    assert.deepEqual(
      normalizeLoginInput({ phone: "+20101234567" }),
      { identifier: "+20101234567", phone: "+20101234567", email: "" },
    );
    assert.deepEqual(
      normalizeLoginInput({ email: "  \u200EAdmin@Pharmacy.COM\u200E " }),
      { identifier: "admin@pharmacy.com", phone: "", email: "admin@pharmacy.com" },
    );
    assert.equal(normalizeEmail("\u2068USER@Example.com\u2069"), "user@example.com");
  });
});

describe("Password canonicalization and repeated login fallback verification", () => {
  it("verifies canonicalized hashes repeatedly across ASCII, Arabic-Indic digits, and BiDi paste", async () => {
    // Simulate signup when showPassword toggled input type="text" on an Arabic keyboard
    const storedHash = await hashPassword("Pass١٢٣٤");

    // Login #1 (pasted or typed with Arabic-Indic digits)
    const first = await verifyPasswordWithFallback("Pass١٢٣٤", storedHash);
    assert.equal(first.matched, true);

    // Login #2 (typed with type="password" forcing ASCII digits)
    const second = await verifyPasswordWithFallback("Pass1234", storedHash);
    assert.equal(second.matched, true);
    assert.equal(second.needsRehash, false);

    // Login #3 (pasted from WhatsApp with invisible BiDi marks and outer space)
    const third = await verifyPasswordWithFallback(" \u200EPass1234\u200E ", storedHash);
    assert.equal(third.matched, true);

    // Wrong password still fails
    const wrong = await verifyPasswordWithFallback("Pass1235", storedHash);
    assert.equal(wrong.matched, false);
  });

  it("rescues and flags self-healing for legacy DB hashes storing raw Arabic-Indic digits", async () => {
    // Legacy hash created before canonicalization (raw U+0661..U+0668 hashed directly)
    const legacyArabicHash = await bcrypt.hash("١٢٣٤٥٦٧٨", 4);

    // User logs in with standard ASCII digits on type="password"
    const res = await verifyPasswordWithFallback("12345678", legacyArabicHash);
    assert.equal(res.matched, true);
    assert.equal(res.needsRehash, true);
    assert.equal(res.canonicalPassword, "12345678");
  });

  it("flags self-healing on first login when legacy DB hash contains invisible clipboard BiDi marks", async () => {
    // User pasted "\u200ESecret123\u200E" during legacy signup AND during Login #1
    const legacyBidiHash = await bcrypt.hash("\u200ESecret123\u200E", 4);

    const firstLogin = await verifyPasswordWithFallback("\u200ESecret123\u200E", legacyBidiHash);
    assert.equal(firstLogin.matched, true);
    assert.equal(firstLogin.needsRehash, true);
    assert.equal(firstLogin.canonicalPassword, "Secret123");

    // Once login() writes hashPassword(firstLogin.canonicalPassword), Login #2 typed cleanly succeeds
    const healedHash = await bcrypt.hash(normalizePasswordForStorage(firstLogin.canonicalPassword), 4);
    const secondLogin = await verifyPasswordWithFallback("Secret123", healedHash);
    assert.equal(secondLogin.matched, true);
    assert.equal(secondLogin.needsRehash, false);
  });
});

describe("Auth password & identifier validation", () => {
  it("rejects empty or whitespace-only login identifiers", async () => {
    for (const payload of [
      { identifier: "   ", password: "TestPass123!" },
      { phone: "", password: "TestPass123!" },
      { email: "\u200E  \u200F", password: "TestPass123!" },
    ]) {
      await assert.rejects(
        () => login(payload),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 400);
          assert.equal(error.code, "VALIDATION_ERROR");
          assert.equal(error.message, "Identifier and password are required.");
          return true;
        },
      );
    }
  });

  it("rejects empty or whitespace-only signup identifiers and accepts plain text, email, and non-11-digit identifiers", async () => {
    const base = {
      name: "Test User",
      password: "Password123!",
      gender: "MALE",
      branchId: "branch-1",
      jobId: "job-1",
    };

    for (const badIdentifier of ["", "   ", "\u200E\u200F", "a".repeat(256)]) {
      await assert.rejects(
        () => createUser({ ...base, phone: badIdentifier }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 400);
          assert.equal(error.code, "VALIDATION_ERROR");
          assert.equal(error.message, "Phone or account identifier is required.");
          return true;
        },
      );
    }

    // Valid non-11-digit identifiers pass identifier validation (fail later on invalid password)
    for (const validIdentifier of ["new.user@company.com", "010123456789", "ahmed_user", "+2010123"]) {
      await assert.rejects(
        () => createUser({ ...base, phone: validIdentifier, password: "short" }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 400);
          assert.equal(error.code, "VALIDATION_ERROR");
          assert.equal(error.message, "Password must be between 8 and 128 characters long.");
          return true;
        },
      );
    }
  });

  it("rejects login passwords longer than 128 characters", async () => {
    await assert.rejects(
      () => login({ phone: "01012345678", password: "a".repeat(129) }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 400);
        assert.equal(error.code, "VALIDATION_ERROR");
        return true;
      },
    );
  });

  it("rejects signup or admin-reset passwords shorter than 8 visible chars or whitespace-only", async () => {
    const base = {
      name: "Test User",
      phone: "01012345678",
      gender: "MALE",
      branchId: "branch-1",
      jobId: "job-1",
    };

    for (const badPassword of ["short", "          ", "\u200E".repeat(12), "x".repeat(129)]) {
      await assert.rejects(
        () => createUser({ ...base, password: badPassword }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 400);
          assert.equal(error.code, "VALIDATION_ERROR");
          return true;
        },
      );
    }

    assert.equal(adminResetPasswordSchema.safeParse({ password: "          " }).success, false);
    const parsed = adminResetPasswordSchema.safeParse({ password: " \u200EPass١٢٣٤\u200E " });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.password, "Pass1234");
    }
  });
});

function invokeApp(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  remoteAddress?: string;
}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const rawBody =
      options.body !== undefined ? Buffer.from(JSON.stringify(options.body), "utf8") : Buffer.alloc(0);
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", {
      value: options.remoteAddress ?? "127.0.0.1",
    });

    const req = new IncomingMessage(socket);
    req.method = options.method;
    req.url = options.url;
    req.headers = {
      host: "localhost",
      ...(options.body !== undefined
        ? {
            "content-type": "application/json",
            "content-length": String(rawBody.length),
          }
        : {}),
      ...Object.fromEntries(
        Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    };

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...args: unknown[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      if (chunk && typeof chunk !== "function") {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(chunk, ...args);
      socket.destroy();
      resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      return result;
    }) as typeof res.end;

    res.on("error", reject);
    app(req, res);
    if (rawBody.length > 0) req.push(rawBody);
    req.push(null);
  });
}

describe("Reverse-proxy IP unwrapping and scoped login rate limiting", () => {
  it("unwraps multi-hop Docker + host proxy X-Forwarded-For and scopes login limits per identifier", async () => {
    // Send 10 malformed-password login requests (400 VALIDATION_ERROR, no DB needed)
    // for user A behind a 2-hop private reverse proxy chain (41.33.10.25 -> 172.18.0.1 -> 172.18.0.4).
    for (let i = 0; i < 10; i++) {
      const res = await invokeApp({
        method: "POST",
        url: "/api/v1/auth/login",
        remoteAddress: "172.18.0.4",
        headers: { "X-Forwarded-For": "41.33.10.25, 172.18.0.1" },
        body: { phone: "01011111111", password: "" },
      });
      assert.equal(res.status, 400);
    }

    // 11th failed attempt for the SAME user (01011111111) from that IP is rate-limited (429)
    const blocked = await invokeApp({
      method: "POST",
      url: "/api/v1/auth/login",
      remoteAddress: "172.18.0.4",
      headers: { "X-Forwarded-For": "41.33.10.25, 172.18.0.1" },
      body: { phone: "01011111111", password: "" },
    });
    assert.equal(blocked.status, 429);

    // A coworker (01022222222) on the SAME pharmacy branch IP is NOT locked out!
    const coworker = await invokeApp({
      method: "POST",
      url: "/api/v1/auth/login",
      remoteAddress: "172.18.0.4",
      headers: { "X-Forwarded-For": "41.33.10.25, 172.18.0.1" },
      body: { phone: "01022222222", password: "" },
    });
    assert.equal(coworker.status, 400);

    // Another client IP (41.33.10.99) behind the SAME 172.18.0.1 host proxy is also distinct
    // (proving trust proxy unwrapped both 172.18.0.4 and 172.18.0.1 instead of collapsing to 172.18.0.1!)
    const otherClientSameProxy = await invokeApp({
      method: "POST",
      url: "/api/v1/auth/login",
      remoteAddress: "172.18.0.4",
      headers: { "X-Forwarded-For": "41.33.10.99, 172.18.0.1" },
      body: { phone: "01011111111", password: "" },
    });
    assert.equal(otherClientSameProxy.status, 400);
  });
});

describe("Concurrent createUser deduplication", () => {
  it("serializes concurrent createUser calls per phone with an advisory lock and rejects the second with 409 ACCOUNT_ALREADY_EXISTS", async () => {
    let pendingRow: { id: string; phone: string; status: string } | null = null;
    let lockQueue: Promise<void> = Promise.resolve();
    const advisoryLockCalls: string[] = [];

    const mutablePrisma = prisma as unknown as Record<string, unknown>;
    const origBranch = prisma.branch;
    const origJob = prisma.job;
    const origUser = prisma.user;
    const origAccountRequest = prisma.accountRequest;
    const origTransaction = prisma.$transaction;

    mutablePrisma.branch = { findUnique: async () => ({ id: "branch-1" }) };
    mutablePrisma.job = { findUnique: async () => ({ id: "job-1" }) };
    mutablePrisma.user = { findFirst: async () => null };
    mutablePrisma.accountRequest = { findFirst: async () => pendingRow };
    mutablePrisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => {
      let releaseLock!: () => void;
      const waitForLock = lockQueue;
      lockQueue = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      let acquiredLock = false;
      const tx = {
        $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join("?");
          assert.match(sql, /pg_advisory_xact_lock\s*\(\s*hashtext\s*\(/i);
          advisoryLockCalls.push(String(values[0] ?? ""));
          await waitForLock;
          acquiredLock = true;
          return 0;
        },
        user: {
          findFirst: async () => null,
        },
        accountRequest: {
          findFirst: async () => pendingRow,
          create: async ({
            data,
          }: {
            data: { id: string; name: string; phone: string; gender: string; status: string };
          }) => {
            pendingRow = { id: data.id, phone: data.phone, status: data.status };
            return {
              ...pendingRow,
              name: data.name,
              gender: data.gender,
              requestedAt: new Date(),
              branch: { id: "branch-1", name: "Main Branch" },
              job: { id: "job-1", name: "Pharmacist" },
            };
          },
        },
      };

      try {
        return await callback(tx);
      } finally {
        if (!acquiredLock) {
          await waitForLock;
        }
        releaseLock();
      }
    };

    try {
      const payload = {
        name: "Concurrent Student",
        phone: "01099887766",
        password: "Password123!",
        gender: "MALE",
        branchId: "branch-1",
        jobId: "job-1",
      };

      const results = await Promise.allSettled([createUser(payload), createUser(payload)]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.ok(rejected[0].reason instanceof AppError);
      assert.equal(rejected[0].reason.status, 409);
      assert.equal(rejected[0].reason.code, "ACCOUNT_ALREADY_EXISTS");
      assert.deepEqual(advisoryLockCalls, ["01099887766", "01099887766"]);
    } finally {
      mutablePrisma.branch = origBranch;
      mutablePrisma.job = origJob;
      mutablePrisma.user = origUser;
      mutablePrisma.accountRequest = origAccountRequest;
      mutablePrisma.$transaction = origTransaction;
    }
  });

  after(async () => {
    if (INTEGRATION_DATABASE_URL) {
      await prisma.$disconnect();
    }
  });

  it(
    "prevents duplicate PENDING_APPROVAL AccountRequest rows on concurrent createUser calls against PostgreSQL",
    { skip: SKIP_DB },
    async () => {
      const suffix = randomUUID().slice(0, 8);
      const phoneDigits = Array.from(randomUUID().replaceAll("-", ""), (ch) =>
        Number.parseInt(ch, 16) % 10,
      ).join("");
      const phone = `0${phoneDigits.slice(0, 10)}`;
      const branch = await prisma.branch.create({
        data: { id: randomUUID(), name: `Concurrent Branch ${suffix}` },
      });
      const job = await prisma.job.create({
        data: { id: randomUUID(), name: `Concurrent Job ${suffix}` },
      });

      try {
        const payload = {
          name: "Concurrent DB Student",
          phone,
          password: "Password123!",
          gender: "FEMALE",
          branchId: branch.id,
          jobId: job.id,
        };

        const results = await Promise.allSettled([createUser(payload), createUser(payload)]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

        assert.equal(fulfilled.length, 1);
        assert.equal(rejected.length, 1);
        assert.ok(rejected[0].reason instanceof AppError);
        assert.equal(rejected[0].reason.status, 409);
        assert.equal(rejected[0].reason.code, "ACCOUNT_ALREADY_EXISTS");

        const count = await prisma.accountRequest.count({
          where: { phone, status: "PENDING_APPROVAL" },
        });
        assert.equal(count, 1);
      } finally {
        await prisma.accountRequest.deleteMany({ where: { phone } });
        await prisma.branch.deleteMany({ where: { id: branch.id } });
        await prisma.job.deleteMany({ where: { id: job.id } });
      }
    },
  );
});

describe("directResetPassword (non-admin password reset without verification)", () => {
  it("validates identifier, password length, and password confirmation", async () => {
    for (const payload of [
      { identifier: "   ", password: "NewPassword1!", confirmPassword: "NewPassword1!" },
      { identifier: "01012345678", password: "short", confirmPassword: "short" },
      { identifier: "01012345678", password: "NewPassword1!", confirmPassword: "OtherPassword1!" },
    ]) {
      await assert.rejects(
        () => directResetPassword(payload),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 400);
          return true;
        },
      );
    }

    await assert.rejects(
      () =>
        directResetPassword({
          identifier: "01012345678",
          password: "NewPassword1!",
          confirmPassword: "OtherPassword1!",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PASSWORD_MISMATCH");
        return true;
      },
    );
  });

  it("resets password for active STUDENT (by phone) and MANAGER (by email) and rejects ADMIN, inactive, and unknown accounts", async () => {
    const records = new Map<string, { id: string; phone: string; email: string | null; role: string; status: string }>([
      ["student", { id: "u-student", phone: "01012345678", email: null, role: "STUDENT", status: "ACTIVE" }],
      ["manager", { id: "u-manager", phone: "01087654321", email: "mgr@pharmacy.com", role: "MANAGER", status: "ACTIVE" }],
      ["admin", { id: "u-admin", phone: "01099999999", email: "admin@pharmacy.com", role: "ADMIN", status: "ACTIVE" }],
      ["inactive", { id: "u-inactive", phone: "01055555555", email: null, role: "STUDENT", status: "INACTIVE" }],
      ["suspended", { id: "u-suspended", phone: "01066666666", email: null, role: "STUDENT", status: "SUSPENDED" }],
    ]);

    const userUpdates: Array<{ where: { id: string }; data: { passwordHash: string; tokenVersion: { increment: number } } }> = [];
    const tokenInvalidations: Array<{ where: { userId: string; usedAt: null }; data: { usedAt: Date } }> = [];

    const mutablePrisma = prisma as unknown as Record<string, unknown>;
    const origUser = prisma.user;
    const origTransaction = prisma.$transaction;

    mutablePrisma.user = {
      findFirst: async (args: {
        where: { OR: Array<{ phone?: { equals: string }; email?: { equals: string } }> };
      }) => {
        const phoneEq = args.where.OR[0]?.phone?.equals?.toLowerCase();
        const emailEq = args.where.OR[1]?.email?.equals?.toLowerCase();
        for (const rec of records.values()) {
          if (rec.phone.toLowerCase() === phoneEq || rec.email?.toLowerCase() === emailEq) {
            return { id: rec.id, role: rec.role, status: rec.status };
          }
        }
        return null;
      },
    };

    mutablePrisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        user: {
          update: async (args: {
            where: { id: string };
            data: { passwordHash: string; tokenVersion: { increment: number } };
          }) => {
            userUpdates.push(args);
            return {};
          },
        },
        passwordResetToken: {
          updateMany: async (args: { where: { userId: string; usedAt: null }; data: { usedAt: Date } }) => {
            tokenInvalidations.push(args);
            return { count: 1 };
          },
        },
      };
      return callback(tx);
    };

    try {
      // STUDENT by phone (with Arabic-Indic digits)
      const studentRes = await directResetPassword({
        identifier: "٠١٠١٢٣٤٥٦٧٨",
        password: "NewPass١٢٣٤",
        confirmPassword: "NewPass1234",
      });
      assert.equal(studentRes.message, "Password has been reset successfully.");
      assert.equal(userUpdates.length, 1);
      assert.equal(userUpdates[0].where.id, "u-student");
      assert.deepEqual(userUpdates[0].data.tokenVersion, { increment: 1 });
      const studentMatch = await verifyPasswordWithFallback("NewPass1234", userUpdates[0].data.passwordHash);
      assert.equal(studentMatch.matched, true);
      assert.equal(tokenInvalidations[0].where.userId, "u-student");

      // MANAGER by email (case-insensitive)
      const managerRes = await directResetPassword({
        identifier: "MGR@PHARMACY.COM",
        password: "ManagerPass1!",
        confirmPassword: "ManagerPass1!",
      });
      assert.equal(managerRes.message, "Password has been reset successfully.");
      assert.equal(userUpdates.length, 2);
      assert.equal(userUpdates[1].where.id, "u-manager");
      assert.deepEqual(userUpdates[1].data.tokenVersion, { increment: 1 });
      const managerMatch = await verifyPasswordWithFallback("ManagerPass1!", userUpdates[1].data.passwordHash);
      assert.equal(managerMatch.matched, true);
      assert.equal(tokenInvalidations[1].where.userId, "u-manager");

      // ADMIN rejected
      await assert.rejects(
        () =>
          directResetPassword({
            identifier: "admin@pharmacy.com",
            password: "NewPassword1!",
            confirmPassword: "NewPassword1!",
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 403);
          assert.equal(error.code, "ADMIN_RESET_NOT_ALLOWED");
          return true;
        },
      );

      // INACTIVE & SUSPENDED rejected
      for (const phone of ["01055555555", "01066666666"]) {
        await assert.rejects(
          () =>
            directResetPassword({
              identifier: phone,
              password: "NewPassword1!",
              confirmPassword: "NewPassword1!",
            }),
          (error: unknown) => {
            assert.ok(error instanceof AppError);
            assert.equal(error.status, 403);
            assert.equal(error.code, "ACCOUNT_NOT_ACTIVE");
            return true;
          },
        );
      }

      // Unknown rejected
      await assert.rejects(
        () =>
          directResetPassword({
            identifier: "01000000000",
            password: "NewPassword1!",
            confirmPassword: "NewPassword1!",
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.status, 404);
          assert.equal(error.code, "USER_NOT_FOUND");
          return true;
        },
      );
    } finally {
      mutablePrisma.user = origUser;
      mutablePrisma.$transaction = origTransaction;
    }
  });
});
