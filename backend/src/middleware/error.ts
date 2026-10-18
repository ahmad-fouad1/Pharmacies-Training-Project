import {
  NextFunction,
  Request,
  Response,
} from "express";

import { ZodError } from "zod";
import { Prisma } from "@prisma/client";

// --------------------------------------------------
// Custom Application Error
// --------------------------------------------------

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

// --------------------------------------------------
// 404 - Route Not Found
// --------------------------------------------------

export function notFound(
  _req: Request,
  res: Response
) {
  return res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found",
    },
  });
}

// --------------------------------------------------
// Global Error Handler
// --------------------------------------------------

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  // ----------------------------------------------
  // Zod validation error
  // ----------------------------------------------

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request",
        details: err.issues,
      },
    });
  }

  // ----------------------------------------------
  // Prisma errors
  // ----------------------------------------------

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: {
          code: "DUPLICATE_RESOURCE",
          message: "A unique field already exists.",
        },
      });
    }

    if (err.code === "P2025") {
      return res.status(404).json({
        error: {
          code: "NOT_FOUND",
          message: "The requested resource was not found.",
        },
      });
    }

    // A missing foreign key target would otherwise surface as a 500.
    if (err.code === "P2003") {
      return res.status(400).json({
        error: {
          code: "REFERENCE_NOT_FOUND",
          message: "A referenced record does not exist.",
        },
      });
    }
  }

  // ----------------------------------------------
  // Request body parsing errors
  // ----------------------------------------------

  const parseError = err as { type?: string };

  if (parseError.type === "entity.parse.failed") {
    return res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
      },
    });
  }

  if (parseError.type === "entity.too.large") {
    return res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds the configured size limit.",
      },
    });
  }

  if (parseError.type === "encoding.unsupported") {
    return res.status(415).json({
      error: {
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Send the request body as application/json.",
      },
    });
  }

  // ----------------------------------------------
  // Convert unknown error to a usable object
  // ----------------------------------------------

  const error = err as any;

  // If the error has a status, use it.
  // Otherwise use 500.
  const status = error.status ?? 500;

  // ----------------------------------------------
  // Log server errors
  // ----------------------------------------------

  if (status >= 500) {
    console.error(err);
  }

  // ----------------------------------------------
  // Send error response
  // ----------------------------------------------

  return res.status(status).json({
    error: {
      code:
        error.code ?? "INTERNAL_ERROR",

      message:
        status >= 500
          ? "Internal server error"
          : error.message ?? "Request failed",
    },
  });
}