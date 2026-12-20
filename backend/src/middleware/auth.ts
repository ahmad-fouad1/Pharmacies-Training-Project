import type { NextFunction, Request, Response } from "express";
import type { Gender } from "@prisma/client";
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
        name: string;
        phone: string;
        email: string | null;
        gender: Gender;
        role: ApiRole;
        status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
        branchId: string;
        jobId: string;
        createdAt: Date;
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
        phone: true,
        email: true,
        gender: true,
        role: true,
        status: true,
        branchId: true,
        jobId: true,
        createdAt: true,
        tokenVersion: true,
      },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError(401, "UNAUTHORIZED", "User is inactive or does not exist.");
    }

    if ((payload.ver ?? 0) !== user.tokenVersion) {
      throw new AppError(401, "UNAUTHORIZED", "Session is no longer valid.");
    }

    req.user = {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      gender: user.gender,
      role: toApiRole(user.role),
      status: user.status,
      branchId: user.branchId,
      jobId: user.jobId,
      createdAt: user.createdAt,
    };

    return next();
  } catch (error) {
    if (error instanceof AppError) return next(error);
    return next(new AppError(401, "UNAUTHORIZED", "Invalid or expired access token."));
  }
}
