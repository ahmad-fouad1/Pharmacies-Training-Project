-- Manual finish requires server-side proof that the student reached the end of
-- the lesson video, so the assignment stores when that happened. The stamp is
-- written once and never moved by a replay.
--
-- IF NOT EXISTS keeps this safe on databases where the column was already
-- created with `prisma db push`.
ALTER TABLE "user_course_assignment"
  ADD COLUMN IF NOT EXISTS "video_ended_at" TIMESTAMP(6);
