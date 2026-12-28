import "./env-setup";

import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, it } from "node:test";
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
import { AppError } from "../src/middleware/error";
import { login } from "../src/modules/auth/auth.service";
import { adminResetPasswordSchema } from "../src/modules/students/student.schemas";
import { createUser } from "../src/modules/users/user.service";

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

describe("Identifier normalization (WhatsApp BiDi marks, Arabic digits, prefixes)", () => {
  it("normalizes Egyptian phones with BiDi marks, spaces, +20 prefix, and Arabic/Persian digits", () => {
    assert.equal(normalizePhone("\u202A01012345678\u202C"), "01012345678");
    assert.equal(normalizePhone("\u200E+20 101-234-5678\u200F"), "01012345678");
    assert.equal(normalizePhone("٠٠٢٠ ١٠١ ٢٣٤ ٥٦٧٨"), "01012345678");
    assert.equal(normalizePhone("۰۱۰۱۲۳۴۵۶۷۸"), "01012345678");
  });

  it("rescues phone numbers misclassified under email due to BiDi marks", () => {
    assert.deepEqual(
      normalizeLoginInput({ email: "\u202A01012345678\u202C" }),
      { phone: "01012345678", email: "" },
    );
    assert.deepEqual(
      normalizeLoginInput({ email: "  \u200EAdmin@Pharmacy.COM\u200E " }),
      { phone: "", email: "admin@pharmacy.com" },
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

describe("Auth password validation", () => {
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
