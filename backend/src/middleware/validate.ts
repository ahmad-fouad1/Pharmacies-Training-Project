import type { Request, RequestHandler } from "express";
import type { ZodType } from "zod";

import { AppError } from "./error";

type ValidatedPart = "body" | "query" | "params";

// Express 5 exposes req.query through a read-only getter, so parsed values are
// published on req.validated instead of being written back onto the request.
declare global {
  namespace Express {
    interface Request {
      validated: Partial<Record<ValidatedPart, unknown>>;
    }
  }
}

export function validate(
  parts: Partial<Record<ValidatedPart, ZodType>>,
): RequestHandler {
  return (req, _res, next) => {
    req.validated ??= {};
    const failures: string[] = [];

    for (const [part, schema] of Object.entries(parts) as Array<
      [ValidatedPart, ZodType]
    >) {
      const result = schema.safeParse(req[part]);

      if (!result.success) {
        for (const issue of result.error.issues) {
          failures.push(`${part}.${issue.path.join(".") || "(root)"}: ${issue.message}`);
        }
        continue;
      }

      req.validated[part] = result.data;
    }

    if (failures.length > 0) {
      return next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          `Invalid request (${failures.join("; ")}).`,
        ),
      );
    }

    return next();
  };
}

export function readValidated<T>(req: Request, part: ValidatedPart): T {
  return req.validated[part] as T;
}
