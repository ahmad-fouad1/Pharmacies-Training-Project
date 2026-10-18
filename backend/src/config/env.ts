import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z
    .coerce
    .number()
    .int()
    .positive()
    .default(4000),

  DATABASE_URL: z
    .string()
    .min(1),

  JWT_SECRET: z
    .string()
    .min(32),

  JWT_EXPIRES_IN: z
    .string()
    .default("1d"),

  CORS_ORIGIN: z
    .string()
    .default("http://localhost:3000"),

  // Per-attachment cap for submission uploads (base64 JSON); the image count
  // and the route's JSON body limit are derived from this value.
  MAX_ATTACHMENT_BYTES: z
    .coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024),

  // SMTP / Email configuration
  SMTP_HOST: z
    .string()
    .min(1),

  SMTP_PORT: z
    .coerce
    .number()
    .int()
    .positive()
    .default(587),

  SMTP_SECURE: z
    .string()
    .default("false")
    .transform((value) => value.toLowerCase() === "true"),

  SMTP_USER: z
    .string()
    .min(1),

  SMTP_PASS: z
    .string()
    .min(1),

  MAIL_FROM: z
    .string()
    .min(1),

  FRONTEND_BASE_URL: z
    .string()
    .url(),
});

export const env = schema.parse(process.env);