-- Add notification tracking columns to user_course_assignment
ALTER TABLE "user_course_assignment" ADD COLUMN "due_soon_notified_at" TIMESTAMP(6);
ALTER TABLE "user_course_assignment" ADD COLUMN "overdue_notified_at" TIMESTAMP(6);

-- Create user_push_subscription table
CREATE TABLE "user_push_subscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_push_subscription_pkey" PRIMARY KEY ("id")
);

-- Add foreign key and indexes
ALTER TABLE "user_push_subscription" ADD CONSTRAINT "user_push_subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "unique_user_push_subscription_endpoint" ON "user_push_subscription"("userId", "endpoint");
CREATE INDEX "idx_user_push_subscription_user" ON "user_push_subscription"("userId");
