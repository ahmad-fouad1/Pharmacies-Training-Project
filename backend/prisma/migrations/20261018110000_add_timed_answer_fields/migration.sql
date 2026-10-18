-- Timed checkpoint questions record the attempt number, the seconds the student
-- took, and the calculated score. The Prisma model gained these columns but no
-- migration was ever written, so the generated client selected fields the
-- database did not have.

-- IF NOT EXISTS keeps this safe on databases where the columns were already
-- created with `prisma db push`.
ALTER TABLE "QuestionSubmission"
  ADD COLUMN IF NOT EXISTS "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "timeToAnswer" SMALLINT,
  ADD COLUMN IF NOT EXISTS "score" REAL;
