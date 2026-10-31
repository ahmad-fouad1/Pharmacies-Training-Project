-- AlterEnum: Remove HIDDEN from AssignmentStatus enum
-- Step 1: Update any rows with status = 'HIDDEN' to 'NOT_STARTED'
UPDATE "user_course_assignment" SET status = 'NOT_STARTED' WHERE status = 'HIDDEN';

-- Step 2: Create new enum type without HIDDEN
CREATE TYPE "AssignmentStatus_new" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

-- Step 3: Alter the column to use the new enum
ALTER TABLE "user_course_assignment" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "user_course_assignment" ALTER COLUMN "status" TYPE "AssignmentStatus_new" USING ("status"::text::"AssignmentStatus_new");
ALTER TABLE "user_course_assignment" ALTER COLUMN "status" SET DEFAULT 'NOT_STARTED';

-- Step 4: Drop old enum type
DROP TYPE "AssignmentStatus";

-- Step 5: Rename new enum to original name
ALTER TYPE "AssignmentStatus_new" RENAME TO "AssignmentStatus";

-- Add hidden boolean column with default false
ALTER TABLE "user_course_assignment" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
