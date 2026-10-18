import type { RequestHandler } from "express";

import type { ApiRole } from "../lib/roles";
import { AppError } from "./error";

/**
 * Must be layered after `authenticate`, which populates `req.user`.
 */
export function requireRole(...roles: ApiRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          "FORBIDDEN",
          `This endpoint requires ${roles.join(" or ")} access.`,
        ),
      );
    }

    return next();
  };
}
