-- Email is treated as a login identifier and is offered as a recovery channel,
-- so it must be unique. Postgres allows multiple NULLs, so students who have
-- never supplied an email are unaffected.

-- Drop the old non-unique index; the unique constraint below replaces it.
DROP INDEX IF EXISTS "User_email_idx";

-- Ensure duplicates are resolved before this migration is applied:
--   SELECT email, COUNT(*) FROM "User" WHERE email IS NOT NULL
--     GROUP BY email HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
