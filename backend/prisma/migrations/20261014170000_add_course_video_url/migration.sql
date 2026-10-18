-- Course creation UIs paste a video link alongside the clip length, so the URL
-- is stored next to Video_duration. Nullable: courses created before this
-- column, and any course whose video lives elsewhere, keep NULL.
ALTER TABLE "Course" ADD COLUMN "videoUrl" TEXT;
