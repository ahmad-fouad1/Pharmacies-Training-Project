-- Create new SkippingPolicy enum
CREATE TYPE "SkippingPolicy" AS ENUM ('ALLOWED', 'NOT_ALLOWED');

-- Rename CANCELLED to HIDDEN in AssignmentStatus enum (PostgreSQL 10+)
ALTER TYPE "AssignmentStatus" RENAME VALUE 'CANCELLED' TO 'HIDDEN';

-- Add new columns to user_course_assignment table
ALTER TABLE "user_course_assignment" ADD COLUMN "performance_rate" REAL;
ALTER TABLE "user_course_assignment" ADD COLUMN "skipping" "SkippingPolicy" NOT NULL DEFAULT 'ALLOWED';
