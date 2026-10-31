import { isOverdue, parseDateOnly, toDateOnly, todayUtc } from "../../lib/dates";
import { AppError } from "../../middleware/error";
import { prisma } from "../../lib/prisma";
import type { AnalyticsOverviewQuery } from "./analytics.schemas";

/** An open assignment is overdue once its due calendar day has fully passed,
 * the same cut-off the assignments filter uses. */
const OPEN_STATUSES = ["NOT_STARTED", "IN_PROGRESS"] as const;

export interface LeaderboardEntry {
  /** Competition rank: portfolio-wide for an admin, branch-only for a manager,
   * whose `totalRanked` is likewise the branch size. */
  rank: number;
  totalRanked: number;
  branchRank: number;
  branchTotal: number;
  userId: string;
  name: string;
  branchId: string;
  branchName: string;
  score: number;
  coursesCompleted: number;
  totalCoursesAssigned: number;
  completionRate: number;
}

export type AttentionKind = "OVERDUE" | "LATE";

/** One attention row is one course: an open assignment past its due day, or a
 * course that was completed past its due day. */
export interface AttentionRow {
  assignmentId: string;
  userId: string;
  name: string;
  phone: string;
  branchName: string;
  courseId: string;
  courseTitle: string;
  kind: AttentionKind;
  dueDate: string;
  completedAt: Date | null;
}

export interface LowPerformer {
  assignmentId: string;
  /** Null only on a completed assignment with no submission on record; both
   * admin actions address a submission, so they are unavailable for that row. */
  submissionId: string | null;
  userId: string;
  name: string;
  branchName: string;
  courseId: string;
  courseTitle: string;
  performanceRate: number;
  dueDate: string;
  completedAt: Date | null;
}

export interface BranchComparison {
  branchId: string;
  branchName: string;
  learnerCount: number;
  averageScore: number | null;
}

export interface AnalyticsOverview {
  leaderboard: LeaderboardEntry[];
  attention: {
    lateOrOverdue: AttentionRow[];
    lowPerformers: LowPerformer[];
  };
  branches: BranchComparison[];
  lowThreshold: number;
  branchId: string | null;
  /** True when the caller is a branch manager: every list is their branch and
   * the ranks are branch-only, so `rank` equals `branchRank`. */
  branchScoped: boolean;
}

interface AnalyticsViewer {
  /** The caller's own branch. `User.branchId` is non-null, so this always exists. */
  branchId: string;
  /** Managers only ever see their branch; admins may filter freely or not at all. */
  branchScoped: boolean;
}

interface RankedLearner {
  userId: string;
  name: string;
  branchId: string;
  branchName: string;
  rawScore: number;
  coursesCompleted: number;
  totalCoursesAssigned: number;
}

const KIND_ORDER: Record<AttentionKind, number> = { OVERDUE: 0, LATE: 1 };

/**
 * Competition ranks over a list already ordered by score: tied scores share the
 * rank of the first tied row, so the next distinct score skips past them.
 */
function competitionRanks(ordered: RankedLearner[]): Map<string, number> {
  const ranks = new Map<string, number>();
  let previousScore: number | null = null;
  let previousRank = 0;

  ordered.forEach((learner, index) => {
    const rank =
      previousScore !== null && learner.rawScore === previousScore
        ? previousRank
        : index + 1;
    previousScore = learner.rawScore;
    previousRank = rank;
    ranks.set(learner.userId, rank);
  });

  return ranks;
}

/**
 * Build the statistics overview: leaderboard, attention lists and branch
 * comparison. `branchId` scopes the leaderboard and both attention lists, while
 * every rank and the branch comparison stay portfolio-wide — filtering one branch
 * never changes what "#3 of 42" means. A branch manager (`viewer.branchScoped`)
 * is an exception: their branch is forced, the ranks are branch-only and only
 * their branch appears in the comparison.
 */
export async function getAnalyticsOverview(
  query: AnalyticsOverviewQuery,
  viewer: AnalyticsViewer,
): Promise<AnalyticsOverview> {
  const { lowThreshold } = query;
  const branchId = viewer.branchScoped ? viewer.branchId : (query.branchId ?? null);
  const today = parseDateOnly(todayUtc());

  const [statsRows, attentionRows, lowRows, branchRows] = await Promise.all([
    prisma.userLearningStats.findMany({
      select: {
        totalPerformancePoints: true,
        totalCoursesAssigned: true,
        coursesCompleted: true,
        user: {
          select: {
            id: true,
            name: true,
            branchId: true,
            branch: { select: { name: true } },
          },
        },
      },
    }),
    // Both attention kinds share one query. `due_date < today` is exact for an
    // open assignment and only a pre-filter for a completed one, because a course
    // due today or later cannot have finished past its due day.
    prisma.userCourseAssignment.findMany({
      where: {
        hidden: false,
        due_date: { lt: today },
        OR: [
          { status: { in: [...OPEN_STATUSES] } },
          { status: "COMPLETED", completed_at: { not: null } },
        ],
      },
      select: {
        id: true,
        status: true,
        due_date: true,
        completed_at: true,
        user: {
          select: {
            id: true,
            name: true,
            phone: true,
            branchId: true,
            branch: { select: { name: true } },
          },
        },
        course: { select: { id: true, title: true } },
      },
    }),
    prisma.userCourseAssignment.findMany({
      where: {
        hidden: false,
        // A rate is only meaningful on a finished course; `status` guards against
        // stray values left on open assignments.
        status: "COMPLETED",
        performance_rate: { not: null, lt: lowThreshold },
      },
      orderBy: [{ performance_rate: "asc" }, { id: "asc" }],
      select: {
        id: true,
        due_date: true,
        completed_at: true,
        performance_rate: true,
        user: {
          select: {
            id: true,
            name: true,
            branchId: true,
            branch: { select: { name: true } },
          },
        },
        course: { select: { id: true, title: true } },
      },
    }),
    prisma.branch.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  if (branchId && !branchRows.some((branch) => branch.id === branchId)) {
    throw new AppError(404, "BRANCH_NOT_FOUND", `No branch with id "${branchId}".`);
  }

  const ranked = statsRows
    .map((row) => ({
      userId: row.user.id,
      name: row.user.name,
      branchId: row.user.branchId,
      branchName: row.user.branch.name,
      rawScore: row.totalPerformancePoints ?? 0,
      coursesCompleted: row.coursesCompleted,
      totalCoursesAssigned: row.totalCoursesAssigned,
    }))
    .sort((a, b) => b.rawScore - a.rawScore || a.name.localeCompare(b.name));

  const globalRanks = competitionRanks(ranked);

  // `ranked` is score-ordered, so every branch slice is too and its ties stay
  // contiguous for the same ranking pass.
  const branchGroups = new Map<string, RankedLearner[]>();
  for (const learner of ranked) {
    const group = branchGroups.get(learner.branchId);
    if (group) group.push(learner);
    else branchGroups.set(learner.branchId, [learner]);
  }

  const branchRanks = new Map<string, Map<string, number>>();
  for (const [groupBranchId, group] of branchGroups) {
    branchRanks.set(groupBranchId, competitionRanks(group));
  }

  const leaderboard: LeaderboardEntry[] = ranked
    .filter((learner) => !branchId || learner.branchId === branchId)
    .map((learner) => {
      const branchRank =
        branchRanks.get(learner.branchId)?.get(learner.userId) ?? 0;
      const branchTotal = branchGroups.get(learner.branchId)?.length ?? 0;

      return {
        // A manager only ever sees branch ranks: a global position would leak
        // how many learners sit outside their branch.
        rank: viewer.branchScoped ? branchRank : (globalRanks.get(learner.userId) ?? 0),
        totalRanked: viewer.branchScoped ? branchTotal : ranked.length,
        branchRank,
        branchTotal,
        userId: learner.userId,
        name: learner.name,
        branchId: learner.branchId,
        branchName: learner.branchName,
        score: Math.round(learner.rawScore),
        coursesCompleted: learner.coursesCompleted,
        totalCoursesAssigned: learner.totalCoursesAssigned,
        completionRate:
          learner.totalCoursesAssigned > 0
            ? Math.round(
                (learner.coursesCompleted / learner.totalCoursesAssigned) * 100,
              )
            : 0,
      };
    });

  const lateOrOverdue: AttentionRow[] = attentionRows
    .filter((row) => !branchId || row.user.branchId === branchId)
    // A finished course is late only once its due day has fully passed;
    // completing on the due day itself is on time.
    .filter(
      (row) =>
        row.status !== "COMPLETED" ||
        (row.completed_at !== null && isOverdue(row.due_date, row.completed_at)),
    )
    .map((row): AttentionRow => ({
      assignmentId: row.id,
      userId: row.user.id,
      name: row.user.name,
      phone: row.user.phone,
      branchName: row.user.branch.name,
      courseId: row.course.id,
      courseTitle: row.course.title,
      kind: row.status === "COMPLETED" ? "LATE" : "OVERDUE",
      dueDate: toDateOnly(row.due_date),
      completedAt: row.completed_at,
    }))
    .sort((a, b) => {
      if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) {
        return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      }
      if (a.kind === "OVERDUE") return a.dueDate.localeCompare(b.dueDate);
      return (
        (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0) ||
        a.dueDate.localeCompare(b.dueDate)
      );
    });

  const belowThresholdRows = lowRows.filter(
    (row) => !branchId || row.user.branchId === branchId,
  );

  // CourseSubmission has no relation to an assignment and keys off
  // (userId, courseId), so the pairs are matched in memory after one query.
  const submissionByPair = new Map<string, string>();
  if (belowThresholdRows.length > 0) {
    const submissions = await prisma.courseSubmission.findMany({
      where: {
        userId: { in: belowThresholdRows.map((row) => row.user.id) },
        courseId: { in: belowThresholdRows.map((row) => row.course.id) },
      },
      select: { id: true, userId: true, courseId: true },
    });
    for (const submission of submissions) {
      submissionByPair.set(
        `${submission.userId}|${submission.courseId}`,
        submission.id,
      );
    }
  }

  const lowPerformers: LowPerformer[] = belowThresholdRows.map((row) => ({
    assignmentId: row.id,
    submissionId: submissionByPair.get(`${row.user.id}|${row.course.id}`) ?? null,
    userId: row.user.id,
    name: row.user.name,
    branchName: row.user.branch.name,
    courseId: row.course.id,
    courseTitle: row.course.title,
    performanceRate: row.performance_rate ?? 0,
    dueDate: toDateOnly(row.due_date),
    completedAt: row.completed_at,
  }));

  // Branch averages stay portfolio-wide under an admin filter and cover learners
  // with at least one completion, so a branch of not-yet-finished learners does
  // not drag the comparison towards zero. A manager sees only their own row.
  const branchTotals = new Map<string, { learnerCount: number; scoreSum: number }>();

  for (const learner of ranked) {
    if (learner.coursesCompleted < 1) continue;

    const totals = branchTotals.get(learner.branchId) ?? {
      learnerCount: 0,
      scoreSum: 0,
    };
    totals.learnerCount += 1;
    totals.scoreSum += learner.rawScore;
    branchTotals.set(learner.branchId, totals);
  }

  const visibleBranches = viewer.branchScoped
    ? branchRows.filter((branch) => branch.id === branchId)
    : branchRows;

  const branches: BranchComparison[] = visibleBranches
    .map((branch) => {
      const totals = branchTotals.get(branch.id);
      return {
        branchId: branch.id,
        branchName: branch.name,
        learnerCount: totals?.learnerCount ?? 0,
        averageScore: totals
          ? Math.round(totals.scoreSum / totals.learnerCount)
          : null,
      };
    })
    .sort(
      (a, b) =>
        (b.averageScore ?? -1) - (a.averageScore ?? -1) ||
        a.branchName.localeCompare(b.branchName),
    );

  return {
    leaderboard,
    attention: { lateOrOverdue, lowPerformers },
    branches,
    lowThreshold,
    branchId,
    branchScoped: viewer.branchScoped,
  };
}
