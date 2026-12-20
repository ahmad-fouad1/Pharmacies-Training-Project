import "./env-setup";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";

import { env } from "../src/config/env";
import { signAccessToken, verifyAccessToken } from "../src/lib/jwt";
import { AppError } from "../src/middleware/error";
import { login } from "../src/modules/auth/auth.service";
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

  it("rejects signup passwords shorter than 8 characters or longer than 128", async () => {
    const base = {
      name: "Test User",
      phone: "01012345678",
      gender: "MALE",
      branchId: "branch-1",
      jobId: "job-1",
    };

    await assert.rejects(
      () => createUser({ ...base, password: "short" }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 400);
        assert.equal(error.code, "VALIDATION_ERROR");
        return true;
      },
    );

    await assert.rejects(
      () => createUser({ ...base, password: "x".repeat(129) }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 400);
        assert.equal(error.code, "VALIDATION_ERROR");
        return true;
      },
    );
  });
});
