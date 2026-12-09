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

  // Root of submission attachment storage. The database only ever holds paths
  // relative to this directory, so moving the folder alongside the env var is a
  // complete relocation of every uploaded file.
  UPLOAD_DIR: z.string().min(1).default("uploads"),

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

  // n8n contact webhook used for learner reminders and learning-path messages.
  // Optional locally so the backend can still run without the integration.
  N8N_CONTACT_WEBHOOK_URL: z
    .string()
    .url()
    .optional(),

  // Web Push (VAPID) configuration
  VAPID_PUBLIC_KEY: z
    .string()
    .min(1),

  VAPID_PRIVATE_KEY: z
    .string()
    .min(1),

  VAPID_SUBJECT: z
    .string()
    .min(1),
});

export const env = schema.parse(process.env);
