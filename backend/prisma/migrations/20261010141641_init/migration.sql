-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'STUDENT');

-- CreateEnum
CREATE TYPE "CourseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubmissionReviewStatus" AS ENUM ('NOT_REVIEWED', 'REVIEWED');

-- CreateEnum
CREATE TYPE "SubmissionAttachmentType" AS ENUM ('IMAGE', 'VOICE');

-- CreateEnum
CREATE TYPE "AccountRequestStatus" AS ENUM ('EMAIL_UNVERIFIED', 'PENDING_APPROVAL', 'REJECTED', 'INVITATION_SENT', 'COMPLETED');

-- CreateTable
CREATE TABLE "Branch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "gender" "Gender" NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'STUDENT',
    "status" "UserStatus" NOT NULL DEFAULT 'INACTIVE',
    "branchId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "thumbnailUrl" TEXT,
    "Video_duration" INTEGER,
    "default_duration_days" INTEGER NOT NULL DEFAULT 1,
    "status" "CourseStatus" NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_path" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "learning_path_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_path_course" (
    "id" TEXT NOT NULL,
    "learning_path_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "course_order" INTEGER NOT NULL,

    CONSTRAINT "learning_path_course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_learning_path" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "learning_path_id" TEXT NOT NULL,
    "assigned_at" DATE NOT NULL,

    CONSTRAINT "user_learning_path_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_course_assignment" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_learning_path_id" TEXT,
    "learning_path_id" TEXT,
    "learning_path_course_id" TEXT,
    "learning_path_course_removed_at" TIMESTAMP(6),
    "duration_days" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "started_at" TIMESTAMP(6),
    "completed_at" TIMESTAMP(6),

    CONSTRAINT "user_course_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseQuestion" (
    "id" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "choices" TEXT[],
    "trueAnswer" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "checkpoint" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionSubmission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "selectedAnswer" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseSubmission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "status" "SubmissionReviewStatus" NOT NULL DEFAULT 'NOT_REVIEWED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseSubmissionAttachment" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "type" "SubmissionAttachmentType" NOT NULL,
    "fileName" TEXT,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "durationSeconds" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseSubmissionAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmissionReview" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "grade" DECIMAL(4,2) NOT NULL,
    "textReview" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubmissionReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "gender" "Gender",
    "branchId" TEXT NOT NULL,
    "jobId" TEXT,
    "status" "AccountRequestStatus" NOT NULL DEFAULT 'EMAIL_UNVERIFIED',
    "emailVerifiedAt" TIMESTAMP(3),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Branch_name_key" ON "Branch"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Job_name_key" ON "Job"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE INDEX "User_branchId_idx" ON "User"("branchId");

-- CreateIndex
CREATE INDEX "User_jobId_idx" ON "User"("jobId");

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateIndex
CREATE INDEX "Course_status_idx" ON "Course"("status");

-- CreateIndex
CREATE INDEX "idx_learning_path_course_path" ON "learning_path_course"("learning_path_id");

-- CreateIndex
CREATE INDEX "idx_learning_path_course_course" ON "learning_path_course"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_learning_path_course" ON "learning_path_course"("learning_path_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_learning_path_order" ON "learning_path_course"("learning_path_id", "course_order");

-- CreateIndex
CREATE UNIQUE INDEX "unique_learning_path_course_id_path" ON "learning_path_course"("id", "learning_path_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_learning_path_course_id_course" ON "learning_path_course"("id", "course_id");

-- CreateIndex
CREATE INDEX "idx_user_learning_path_user" ON "user_learning_path"("user_id");

-- CreateIndex
CREATE INDEX "idx_user_learning_path_path" ON "user_learning_path"("learning_path_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_user_learning_path_id_path" ON "user_learning_path"("id", "learning_path_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_user_learning_path_id_path_user" ON "user_learning_path"("id", "learning_path_id", "user_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_user" ON "user_course_assignment"("user_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_course" ON "user_course_assignment"("course_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_user_path" ON "user_course_assignment"("user_learning_path_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_learning_path" ON "user_course_assignment"("learning_path_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_path_course" ON "user_course_assignment"("learning_path_course_id");

-- CreateIndex
CREATE INDEX "idx_user_course_assignment_due_date" ON "user_course_assignment"("due_date");

-- CreateIndex
CREATE INDEX "CourseQuestion_courseId_idx" ON "CourseQuestion"("courseId");

-- CreateIndex
CREATE INDEX "CourseQuestion_courseId_checkpoint_idx" ON "CourseQuestion"("courseId", "checkpoint");

-- CreateIndex
CREATE INDEX "QuestionSubmission_questionId_idx" ON "QuestionSubmission"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionSubmission_userId_questionId_key" ON "QuestionSubmission"("userId", "questionId");

-- CreateIndex
CREATE INDEX "CourseSubmission_courseId_status_idx" ON "CourseSubmission"("courseId", "status");

-- CreateIndex
CREATE INDEX "CourseSubmission_status_submittedAt_idx" ON "CourseSubmission"("status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CourseSubmission_userId_courseId_key" ON "CourseSubmission"("userId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseSubmissionAttachment_submissionId_type_key" ON "CourseSubmissionAttachment"("submissionId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "SubmissionReview_submissionId_key" ON "SubmissionReview"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountRequest_userId_key" ON "AccountRequest"("userId");

-- CreateIndex
CREATE INDEX "AccountRequest_email_idx" ON "AccountRequest"("email");

-- CreateIndex
CREATE INDEX "AccountRequest_status_idx" ON "AccountRequest"("status");

-- CreateIndex
CREATE INDEX "AccountRequest_branchId_idx" ON "AccountRequest"("branchId");

-- CreateIndex
CREATE INDEX "AccountRequest_jobId_idx" ON "AccountRequest"("jobId");

-- CreateIndex
CREATE INDEX "AccountRequest_email_status_idx" ON "AccountRequest"("email", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_course" ADD CONSTRAINT "learning_path_course_learning_path_id_fkey" FOREIGN KEY ("learning_path_id") REFERENCES "learning_path"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_course" ADD CONSTRAINT "learning_path_course_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_learning_path" ADD CONSTRAINT "user_learning_path_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_learning_path" ADD CONSTRAINT "user_learning_path_learning_path_id_fkey" FOREIGN KEY ("learning_path_id") REFERENCES "learning_path"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_assignment" ADD CONSTRAINT "user_course_assignment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_assignment" ADD CONSTRAINT "user_course_assignment_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_assignment" ADD CONSTRAINT "user_course_assignment_user_learning_path_id_learning_path_fkey" FOREIGN KEY ("user_learning_path_id", "learning_path_id", "user_id") REFERENCES "user_learning_path"("id", "learning_path_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_assignment" ADD CONSTRAINT "user_course_assignment_learning_path_course_id_fkey" FOREIGN KEY ("learning_path_course_id") REFERENCES "learning_path_course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseQuestion" ADD CONSTRAINT "CourseQuestion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionSubmission" ADD CONSTRAINT "QuestionSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionSubmission" ADD CONSTRAINT "QuestionSubmission_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "CourseQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseSubmission" ADD CONSTRAINT "CourseSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseSubmission" ADD CONSTRAINT "CourseSubmission_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseSubmissionAttachment" ADD CONSTRAINT "CourseSubmissionAttachment_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "CourseSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmissionReview" ADD CONSTRAINT "SubmissionReview_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "CourseSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountRequest" ADD CONSTRAINT "AccountRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountRequest" ADD CONSTRAINT "AccountRequest_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountRequest" ADD CONSTRAINT "AccountRequest_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountRequest" ADD CONSTRAINT "AccountRequest_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
