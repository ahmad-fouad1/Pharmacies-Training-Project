-- CreateTable
CREATE TABLE "user_learning_stats" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "totalCoursesAssigned" INTEGER NOT NULL DEFAULT 0,
    "coursesCompleted" INTEGER NOT NULL DEFAULT 0,
    "coursesCompletedOnTime" INTEGER NOT NULL DEFAULT 0,
    "coursesCompletedLate" INTEGER NOT NULL DEFAULT 0,
    "totalLearningMinutes" INTEGER NOT NULL DEFAULT 0,
    "totalCompletionDays" REAL NOT NULL DEFAULT 0,
    "totalQuestionsAnswered" INTEGER NOT NULL DEFAULT 0,
    "totalQuestionsCorrect" INTEGER NOT NULL DEFAULT 0,
    "totalQuestionsWrong" INTEGER NOT NULL DEFAULT 0,
    "totalTimeToAnswerSeconds" INTEGER NOT NULL DEFAULT 0,
    "totalPerformancePoints" REAL,
    "lastActivityAt" TIMESTAMP(6),
    "updatedAt" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "user_learning_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_course_performance_log" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "performanceRate" REAL NOT NULL,
    "questionsCorrect" INTEGER NOT NULL,
    "questionsWrong" INTEGER NOT NULL,
    "questionsTotal" INTEGER NOT NULL,
    "timeToAnswerSeconds" INTEGER,
    "completionDays" REAL,
    "completedAt" TIMESTAMP(6) NOT NULL,
    "completedLate" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_course_performance_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_learning_stats_userId_key" ON "user_learning_stats"("userId");

-- CreateIndex
CREATE INDEX "idx_user_learning_stats_user" ON "user_learning_stats"("userId");

-- CreateIndex
CREATE INDEX "idx_course_perf_user" ON "user_course_performance_log"("userId");

-- CreateIndex
CREATE INDEX "idx_course_perf_course" ON "user_course_performance_log"("courseId");

-- CreateIndex
CREATE INDEX "idx_course_perf_date" ON "user_course_performance_log"("completedAt");

-- AddForeignKey
ALTER TABLE "user_learning_stats" ADD CONSTRAINT "user_learning_stats_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_performance_log" ADD CONSTRAINT "user_course_performance_log_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_course_performance_log" ADD CONSTRAINT "user_course_performance_log_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
