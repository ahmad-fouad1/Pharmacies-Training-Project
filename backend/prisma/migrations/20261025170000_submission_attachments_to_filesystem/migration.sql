-- Submission attachments stop living in PostgreSQL and become files under
-- UPLOAD_DIR. The row keeps only the path relative to that root (plus the
-- metadata the review UI already shows), so the bytea column is dropped rather
-- than kept as a fallback.
--
-- Adding filePath as NOT NULL is deliberate: on a database that still holds
-- attachment bytes it fails loudly instead of quietly creating rows that point
-- at nothing, which is the signal to export those files first.
ALTER TABLE "CourseSubmissionAttachment" DROP COLUMN IF EXISTS "data";

ALTER TABLE "CourseSubmissionAttachment"
  ADD COLUMN IF NOT EXISTS "filePath" TEXT NOT NULL;
