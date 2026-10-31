import { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../../lib/prisma";
import { newId } from "../../lib/ids";

// FinalScore = round(clamp(9900 * s / (100 * n) + 100 * n / k, 0, 10000))
// where n = completed courses that produced a performance_rate, s = their sum,
// k = number of PUBLISHED courses. Quality dominates (99% of the scale);
// catalog consistency contributes at most MAX_CONSISTENCY_BONUS. n = 0 -> 0.
const MAX_SCORE = 10000;
const BASE_SCORE_WEIGHT = 9900;
const MAX_CONSISTENCY_BONUS = 100;

type Db = PrismaClient | Prisma.TransactionClient;

function calculateTotalPerformanceScore(
  rateSum: number,
  ratedCount: number,
  publishedCourseCount: number,
): number {
  if (ratedCount === 0) return 0;

  const baseScore = (BASE_SCORE_WEIGHT * rateSum) / (100 * ratedCount);
  const consistencyBonus =
    publishedCourseCount > 0
      ? (MAX_CONSISTENCY_BONUS * ratedCount) / publishedCourseCount
      : 0;

  return Math.round(
    Math.min(MAX_SCORE, Math.max(0, baseScore + consistencyBonus)),
  );
}

async function computeUserPerformanceScore(
  db: Db,
  userId: string,
): Promise<number> {
  const [agg, publishedCourseCount] = await Promise.all([
    db.userCoursePerformanceLog.aggregate({
      where: { userId, performanceRate: { not: null } },
      _sum: { performanceRate: true },
      _count: { performanceRate: true },
    }),
    db.course.count({ where: { status: "PUBLISHED" } }),
  ]);

  return calculateTotalPerformanceScore(
    agg._sum.performanceRate ?? 0,
    agg._count.performanceRate,
    publishedCourseCount,
  );
}

/**
 * Update learning stats when a user completes a course.
 * Called after finishMyAssignment sets status to COMPLETED.
 */
export async function recordCourseCompletion(params: {
  userId: string;
  courseId: string;
  assignmentId: string;
  performanceRate: number | null;
  questionsCorrect: number;
  questionsWrong: number;
  questionsTotal: number;
  timeToAnswerSeconds: number | null;
  completedAt: Date;
  completedLate: boolean;
  startDate: Date;
  videoDurationMinutes?: number | null;
}) {
  const {
    userId,
    courseId,
    assignmentId,
    performanceRate,
    questionsCorrect,
    questionsWrong,
    questionsTotal,
    timeToAnswerSeconds,
    completedAt,
    completedLate,
    startDate,
    videoDurationMinutes,
  } = params;

  // Calculate completion days
  const completionDays =
    (completedAt.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24);

  await prisma.$transaction(async (tx) => {
    // Insert performance log entry (performanceRate stays null for same-day
    // courses, which are excluded from the score entirely)
    await tx.userCoursePerformanceLog.create({
      data: {
        id: newId(),
        userId,
        courseId,
        assignmentId,
        performanceRate,
        questionsCorrect,
        questionsWrong,
        questionsTotal,
        timeToAnswerSeconds,
        completionDays,
        completedAt,
        completedLate,
      },
    });

    const totalPerformancePoints = await computeUserPerformanceScore(tx, userId);

    // Upsert and update aggregate stats
    const existing = await tx.userLearningStats.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (existing) {
      await tx.userLearningStats.update({
        where: { userId },
        data: {
          coursesCompleted: { increment: 1 },
          coursesCompletedOnTime: completedLate
            ? undefined
            : { increment: 1 },
          coursesCompletedLate: completedLate ? { increment: 1 } : undefined,
          totalQuestionsAnswered: { increment: questionsTotal },
          totalQuestionsCorrect: { increment: questionsCorrect },
          totalQuestionsWrong: { increment: questionsWrong },
          totalTimeToAnswerSeconds: {
            increment: timeToAnswerSeconds ?? 0,
          },
          totalPerformancePoints,
          totalLearningMinutes: {
            increment: videoDurationMinutes ?? 0,
          },
          totalCompletionDays: { increment: completionDays },
          lastActivityAt: completedAt,
        },
      });
    } else {
      await tx.userLearningStats.create({
        data: {
          id: newId(),
          userId,
          coursesCompleted: 1,
          coursesCompletedOnTime: completedLate ? 0 : 1,
          coursesCompletedLate: completedLate ? 1 : 0,
          totalQuestionsAnswered: questionsTotal,
          totalQuestionsCorrect: questionsCorrect,
          totalQuestionsWrong: questionsWrong,
          totalTimeToAnswerSeconds: timeToAnswerSeconds ?? 0,
          totalPerformancePoints,
          totalLearningMinutes: videoDurationMinutes ?? 0,
          totalCompletionDays: completionDays,
          lastActivityAt: completedAt,
        },
      });
    }
  });
}

/**
 * Reverse the stats when admin triggers redo.
 * Removes the performance log and decrements aggregate stats.
 */
export async function reverseCourseCompletion(assignmentId: string) {
  // Find the performance log for this assignment
  const log = await prisma.userCoursePerformanceLog.findFirst({
    where: { assignmentId },
    select: {
      id: true,
      userId: true,
      questionsTotal: true,
      questionsCorrect: true,
      questionsWrong: true,
      timeToAnswerSeconds: true,
      performanceRate: true,
      completedLate: true,
      completionDays: true,
    },
  });

  if (!log) return; // No stats to reverse

  await prisma.$transaction(async (tx) => {
    // Delete the log entry
    await tx.userCoursePerformanceLog.delete({
      where: { id: log.id },
    });

    const totalPerformancePoints = await computeUserPerformanceScore(
      tx,
      log.userId,
    );

    // Decrement aggregate stats
    await tx.userLearningStats.update({
      where: { userId: log.userId },
      data: {
        coursesCompleted: { decrement: 1 },
        coursesCompletedOnTime: log.completedLate
          ? undefined
          : { decrement: 1 },
        coursesCompletedLate: log.completedLate ? { decrement: 1 } : undefined,
        totalQuestionsAnswered: { decrement: log.questionsTotal },
        totalQuestionsCorrect: { decrement: log.questionsCorrect },
        totalQuestionsWrong: { decrement: log.questionsWrong },
        totalTimeToAnswerSeconds: {
          decrement: log.timeToAnswerSeconds ?? 0,
        },
        totalPerformancePoints,
        totalCompletionDays: { decrement: log.completionDays ?? 0 },
      },
    });
  });
}

/**
 * Rebuild every aggregate counter for one learner from the rows that still
 * exist: assignment count for what was assigned, performance logs for what was
 * completed. Removing a course outright has to leave the totals consistent
 * instead of decrementing a fixed set of fields, because completions, watch
 * minutes and question counts are all derived from those same rows.
 */
export async function recomputeUserAggregateStats(db: Db, userId: string) {
  const [logs, totalCoursesAssigned] = await Promise.all([
    db.userCoursePerformanceLog.findMany({
      where: { userId },
      orderBy: { completedAt: "asc" },
      select: {
        courseId: true,
        completedAt: true,
        completedLate: true,
        questionsTotal: true,
        questionsCorrect: true,
        questionsWrong: true,
        timeToAnswerSeconds: true,
        completionDays: true,
      },
    }),
    db.userCourseAssignment.count({ where: { user_id: userId } }),
  ]);

  const courseIds = [...new Set(logs.map((log) => log.courseId))];
  const courses =
    courseIds.length > 0
      ? await db.course.findMany({
          where: { id: { in: courseIds } },
          select: { id: true, Video_duration: true },
        })
      : [];
  // Watch minutes were added per completion as the course length in minutes, so
  // the same rule rebuilds them from the logs that survived.
  const minutesByCourse = new Map(
    courses.map((course) => [
      course.id,
      course.Video_duration ? Math.round(course.Video_duration / 60) : 0,
    ]),
  );

  const totals = {
    totalCoursesAssigned,
    coursesCompleted: logs.length,
    coursesCompletedOnTime: logs.filter((log) => !log.completedLate).length,
    coursesCompletedLate: logs.filter((log) => log.completedLate).length,
    totalLearningMinutes: logs.reduce(
      (sum, log) => sum + (minutesByCourse.get(log.courseId) ?? 0),
      0,
    ),
    totalCompletionDays: logs.reduce((sum, log) => sum + (log.completionDays ?? 0), 0),
    totalQuestionsAnswered: logs.reduce((sum, log) => sum + log.questionsTotal, 0),
    totalQuestionsCorrect: logs.reduce((sum, log) => sum + log.questionsCorrect, 0),
    totalQuestionsWrong: logs.reduce((sum, log) => sum + log.questionsWrong, 0),
    totalTimeToAnswerSeconds: logs.reduce(
      (sum, log) => sum + (log.timeToAnswerSeconds ?? 0),
      0,
    ),
    lastActivityAt: logs.length > 0 ? logs[logs.length - 1].completedAt : null,
  };

  const totalPerformancePoints = await computeUserPerformanceScore(db, userId);
  const existing = await db.userLearningStats.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (existing) {
    await db.userLearningStats.update({
      where: { userId },
      data: { ...totals, totalPerformancePoints },
    });
  } else {
    await db.userLearningStats.create({
      data: {
        id: newId(),
        userId,
        ...totals,
        totalPerformancePoints,
      },
    });
  }
}

/**
 * Increment totalCoursesAssigned when a new assignment is created.
 */
export async function incrementAssignedCourses(userId: string) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.userLearningStats.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (existing) {
      await tx.userLearningStats.update({
        where: { userId },
        data: { totalCoursesAssigned: { increment: 1 } },
      });
    } else {
      await tx.userLearningStats.create({
        data: {
          id: newId(),
          userId,
          totalCoursesAssigned: 1,
          totalPerformancePoints: 0,
        },
      });
    }
  });
}

/**
 * Get user's learning stats with calculated averages.
 */
export async function getUserLearningStats(userId: string) {
  const [existing, user, assignedNow] = await Promise.all([
    prisma.userLearningStats.findUnique({
      where: { userId },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { branchId: true },
    }),
    prisma.userCourseAssignment.count({
      where: { user_id: userId, hidden: false },
    }),
  ]);

  // Assignments created before the stats counter existed leave a learner with no
  // row at all. Answer with zeros rather than a 404 so the profile still renders,
  // and read the assigned count live because the incremental counter was never
  // bumped for them.
  const stats = existing ?? {
    id: null,
    userId,
    totalCoursesAssigned: assignedNow,
    coursesCompleted: 0,
    coursesCompletedOnTime: 0,
    coursesCompletedLate: 0,
    totalLearningMinutes: 0,
    totalCompletionDays: 0,
    totalQuestionsAnswered: 0,
    totalQuestionsCorrect: 0,
    totalQuestionsWrong: 0,
    totalTimeToAnswerSeconds: 0,
    totalPerformancePoints: null,
    lastActivityAt: null,
    updatedAt: new Date(),
  };

  const score = stats.totalPerformancePoints ?? 0;

  const [overallHigher, totalRanked, branchHigher, branchTotal] =
    await Promise.all([
      // Competition ranking: ties share the same rank
      prisma.userLearningStats.count({
        where: { totalPerformancePoints: { gt: score } },
      }),
      prisma.userLearningStats.count(),
      user
        ? prisma.userLearningStats.count({
            where: {
              user: { branchId: user.branchId },
              totalPerformancePoints: { gt: score },
            },
          })
        : Promise.resolve(0),
      user
        ? prisma.userLearningStats.count({
            where: { user: { branchId: user.branchId } },
          })
        : Promise.resolve(0),
    ]);

  // Calculate derived metrics
  const successRate =
    stats.totalQuestionsAnswered > 0
      ? ((stats.totalQuestionsCorrect - stats.totalQuestionsWrong) /
          stats.totalQuestionsAnswered) *
        100
      : 0;

  const averageTimeToAnswer =
    stats.totalQuestionsAnswered > 0
      ? stats.totalTimeToAnswerSeconds / stats.totalQuestionsAnswered
      : 0;

  const averageCompletionDays =
    stats.coursesCompleted > 0
      ? stats.totalCompletionDays / stats.coursesCompleted
      : 0;

  // A learner without a row is absent from these counts; add them back so the
  // rank never reads "#1 of 0".
  const uncounted = existing ? 0 : 1;

  return {
    ...stats,
    successRate,
    averageTimeToAnswer,
    averageCompletionDays,
    score,
    overallRank: overallHigher + 1,
    totalRankedUsers: totalRanked + uncounted,
    branchRank: branchHigher + 1,
    branchTotalUsers: branchTotal + uncounted,
  };
}

/**
 * Add video watch time to learning stats.
 */
export async function addVideoWatchTime(
  userId: string,
  videoDurationMinutes: number,
) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.userLearningStats.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (existing) {
      await tx.userLearningStats.update({
        where: { userId },
        data: {
          totalLearningMinutes: { increment: videoDurationMinutes },
          lastActivityAt: new Date(),
        },
      });
    } else {
      await tx.userLearningStats.create({
        data: {
          id: newId(),
          userId,
          totalLearningMinutes: videoDurationMinutes,
          totalPerformancePoints: 0,
          lastActivityAt: new Date(),
        },
      });
    }
  });
}

/**
 * Recompute totalPerformancePoints for every user from their performance
 * logs. The consistency bonus depends on the number of PUBLISHED courses,
 * so this must run whenever a course is created or its status changes.
 */
export async function recalcAllPerformanceScores(): Promise<number> {
  const [publishedCourseCount, groups, statsRows] = await Promise.all([
    prisma.course.count({ where: { status: "PUBLISHED" } }),
    prisma.userCoursePerformanceLog.groupBy({
      by: ["userId"],
      where: { performanceRate: { not: null } },
      _sum: { performanceRate: true },
      _count: { performanceRate: true },
    }),
    prisma.userLearningStats.findMany({
      select: { id: true, userId: true, totalPerformancePoints: true },
    }),
  ]);

  const scoreByUser = new Map(
    groups.map((group) => [
      group.userId,
      calculateTotalPerformanceScore(
        group._sum.performanceRate ?? 0,
        group._count.performanceRate,
        publishedCourseCount,
      ),
    ]),
  );

  const updates = statsRows
    .map((row) => ({
      id: row.id,
      score: scoreByUser.get(row.userId) ?? 0,
      current: row.totalPerformancePoints,
    }))
    .filter((row) => row.current !== row.score);

  if (updates.length === 0) return 0;

  await prisma.$transaction(
    updates.map((row) =>
      prisma.userLearningStats.update({
        where: { id: row.id },
        data: { totalPerformancePoints: row.score },
      }),
    ),
  );

  return updates.length;
}
