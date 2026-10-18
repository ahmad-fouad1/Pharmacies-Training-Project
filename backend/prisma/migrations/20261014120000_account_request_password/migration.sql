-- Account-request activation flow: a signup now files an AccountRequest row
-- (status PENDING_APPROVAL) instead of creating an INACTIVE user, and
-- approving the request creates the account in one transaction.

-- The signup password is stored hashed so approval can create the account
-- without asking the user for it again.
ALTER TABLE "AccountRequest" ADD COLUMN "passwordHash" TEXT NOT NULL;

-- The signup form always supplies phone, gender, and job, and approval needs
-- all three to build the account. The table was unused before (zero rows),
-- so tightening nullability is safe.
ALTER TABLE "AccountRequest" ALTER COLUMN "phone" SET NOT NULL;
ALTER TABLE "AccountRequest" ALTER COLUMN "gender" SET NOT NULL;
ALTER TABLE "AccountRequest" ALTER COLUMN "jobId" SET NOT NULL;

-- A required jobId must no longer be nulled when a job is deleted: block the
-- deletion instead, matching how User references its job.
ALTER TABLE "AccountRequest" DROP CONSTRAINT "AccountRequest_jobId_fkey";
ALTER TABLE "AccountRequest"
  ADD CONSTRAINT "AccountRequest_jobId_fkey" FOREIGN KEY ("jobId")
  REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
