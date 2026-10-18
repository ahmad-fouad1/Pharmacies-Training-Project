import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { verifyAccessToken } from "../lib/jwt";
import { AppError } from "./error";
import type { ApiRole } from "../lib/roles";
import { toApiRole } from "../lib/roles";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: ApiRole;
        branchId: string;
        name: string;
        email: string | null;
        status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
      };
    }
  }
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  try {
    const authorization = req.headers.authorization;
    // The auth scheme is case-insensitive per RFC 7235, and a JWT never
    // contains whitespace, so the token is the remainder of the header value.
    const presented = /^bearer\s+(\S+)$/i.exec(authorization ?? "");
    if (!presented) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
    }

    const token = presented[1];

    const payload = verifyAccessToken(token);
    if (!payload.sub) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid access token.");
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        branchId: true,
      },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError(401, "UNAUTHORIZED", "User is inactive or does not exist.");
    }

    req.user = {
      id: user.id,
      role: toApiRole(user.role),
      branchId: user.branchId,
      name: user.name,
      email: user.email,
      status: user.status,
    };

    return next();
  } catch (error) {
    if (error instanceof AppError) return next(error);
    return next(new AppError(401, "UNAUTHORIZED", "Invalid or expired access token."));
  }
}
