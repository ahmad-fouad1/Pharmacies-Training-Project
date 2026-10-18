-- Block E: multiple images + at most one voice per submission, and a grade
-- range that can express 100.00.

-- The old unique index allowed at most one IMAGE and one VOICE per submission;
-- the API now accepts many images (capped in code) and validators enforce the
-- single-voice rule, so replace the unique index with a plain lookup index.
DROP INDEX "CourseSubmissionAttachment_submissionId_type_key";
CREATE INDEX "CourseSubmissionAttachment_submissionId_idx" ON "CourseSubmissionAttachment"("submissionId");

-- DECIMAL(4,2) tops out at 99.99; widening keeps existing values unchanged and
-- lets a review award 100.00.
ALTER TABLE "SubmissionReview" ALTER COLUMN "grade" TYPE DECIMAL(5,2);
