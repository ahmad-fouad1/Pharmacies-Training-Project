/**
 * Test environment setup.
 *
 * Imported first by every test file: `config/env` parses `process.env` at import
 * time, so the values below have to exist before anything reaches it. dotenv does
 * not overwrite variables that are already set, and this module runs before it,
 * which is exactly why UPLOAD_DIR is assigned rather than defaulted.
 */
import "dotenv/config";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import webpush from "web-push";

import { withTestDatabase } from "./test-db-url";

/**
 * `USE_TEST_DB=1` reuses the development connection string with the database
 * name swapped, so no credentials have to be typed into a shell command — and
 * leaving it unset makes "point the tests at the dev schema" impossible.
 */

/**
 * A separate database is mandatory: these tests create learners and submissions
 * and delete whole assignments.
 */
export const INTEGRATION_DATABASE_URL =
  process.env.USE_TEST_DB === "1"
    ? withTestDatabase(process.env.DATABASE_URL ?? "")
    : "";

process.env.NODE_ENV = "test";

// Never write into the developer's real uploads folder.
export const uploadDir = fs.mkdtempSync(
  path.join(os.tmpdir(), "training-attachments-test-"),
);
process.env.UPLOAD_DIR = uploadDir;

if (INTEGRATION_DATABASE_URL) {
  process.env.DATABASE_URL = INTEGRATION_DATABASE_URL;
}

// Credentials and endpoints are irrelevant to storage behaviour, but the schema
// in config/env requires them, so give them non-secret placeholders.
process.env.JWT_SECRET ??= "0123456789abcdef0123456789abcdef-test-only";
process.env.SMTP_HOST ??= "localhost";
process.env.SMTP_USER ??= "test";
process.env.SMTP_PASS ??= "test";
process.env.MAIL_FROM ??= "Training Portal <test@example.com>";
process.env.FRONTEND_BASE_URL ??= "http://localhost:3000";
process.env.VAPID_SUBJECT ??= "mailto:test@example.com";

// web-push validates the VAPID pair when the notifications module is imported,
// so the placeholders have to be structurally real keys.
if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
  const keys = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
}

export function cleanupUploadDir() {
  fs.rmSync(uploadDir, { recursive: true, force: true });
}
