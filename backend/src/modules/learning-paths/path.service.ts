import { Prisma, type AssignmentStatus } from "@prisma/client";

import { addDays, parseDateOnly, toDateOnly, todayUtc } from "../../lib/dates";
import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import type {
  AssignByInput,
  PathCreateInput,
  PathFilterQuery,
  PathUpdateInput,
  SetPathCoursesInput,
} from "./path.schemas";
import type { StudentFilterQuery } from "../students/student.schemas";
import { studentSelect, studentWhere } from "../students/student.service";

const STATUS_PRIORITY: Record<AssignmentStatus, number> = {
  IN_PROGRESS: 0,
  NOT_STARTED: 1,
  COMPLETED: 2,
  CANCELLED: 3,
};

function laterDay(a: string, b: string): string {
  return a >= b ? a : b;
}

const pathSelect = { id: true, name: true } as const;
type PathRecord = Prisma.LearningPathGetPayload<{ select: typeof pathSelect }>;

function toPathDto(path: PathRecord) {
  return { ...path };
}

export async function requirePath(id: string) {
  const path = await prisma.learningPath.findUnique({
    where: { id },
    select: pathSelect,
  });
  if (!path) {
    throw new AppError(
      404,
      "LEARNING_PATH_NOT_FOUND",
      "The requested learning path was not found.",
    );
  }
  return path;
}

export async function createPath(input: PathCreateInput) {
  const path = await prisma.learningPath
    .create({ data: { id: newId(), name: input.name }, select: pathSelect })
    .catch((error) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          "A learning path with this name already exists.",
        );
      }
      throw error;
    });

  return { ...toPathDto(path), courseCount: 0 };
}

export async function listPaths(filter: PathFilterQuery) {
  const where: Prisma.LearningPathWhereInput = {};
  if (filter.search) {
    where.name = { contains: filter.search, mode: "insensitive" };
  }

  const [total, paths] = await Promise.all([
    prisma.learningPath.count({ where }),
    prisma.learningPath.findMany({
      where,
      orderBy: { name: "asc" },
      skip: toSkip(filter),
      take: filter.pageSize,
      select: {
        ...pathSelect,
        _count: { select: { courses: true, userPaths: true } },
      },
    }),
  ]);

  return {
    learningPaths: paths.map(({ _count, ...record }) => ({
      ...toPathDto(record),
      courseCount: _count.courses,
      assignedStudentCount: _count.userPaths,
    })),
    meta: buildMeta(total, filter),
  };
}

export async function getPathById(id: string) {
  const path = await prisma.learningPath.findUnique({
    where: { id },
    select: {
      ...pathSelect,
      _count: { select: { userPaths: true } },
      courses: {
        orderBy: { course_order: "asc" },
        select: {
          id: true,
          course_order: true,
          duration_days: true,
          course: {
            select: {
              id: true,
              title: true,
              status: true,
              Video_duration: true,
              default_duration_days: true,
            },
          },
        },
      },
    },
  });

  if (!path) {
    throw new AppError(
      404,
      "LEARNING_PATH_NOT_FOUND",
      "The requested learning path was not found.",
    );
  }

  const courseIds = path.courses.map((entry) => entry.course.id);

  const [questionCounts, assignmentStats] = await Promise.all([
    courseIds.length > 0
      ? prisma.courseQuestion.groupBy({
          by: ["courseId"],
          where: { courseId: { in: courseIds }, isActive: true },
          _count: { courseId: true },
        })
      : [],
    courseIds.length > 0
      ? prisma.userCourseAssignment.groupBy({
          by: ["course_id", "status"],
          where: {
            course_id: { in: courseIds },
            learning_path_id: id,
          },
          _count: { id: true },
        })
      : [],
  ]);

  const questionsByCourse = Object.fromEntries(
    questionCounts.map((row) => [row.courseId, row._count.courseId]),
  );

  const assignmentsByCourseStatus = new Map<string, Record<string, number>>();
  for (const row of assignmentStats) {
    const bucket = assignmentsByCourseStatus.get(row.course_id) ?? {};
    bucket[row.status] = (bucket[row.status] ?? 0) + row._count.id;
    assignmentsByCourseStatus.set(row.course_id, bucket);
  }

  const stats = { notStarted: 0, inProgress: 0, completed: 0, cancelled: 0 };
  for (const bucket of assignmentsByCourseStatus.values()) {
    stats.notStarted += bucket.NOT_STARTED ?? 0;
    stats.inProgress += bucket.IN_PROGRESS ?? 0;
    stats.completed += bucket.COMPLETED ?? 0;
    stats.cancelled += bucket.CANCELLED ?? 0;
  }

  return {
    learningPath: {
      ...toPathDto(path),
      assignedStudentCount: path._count.userPaths,
      courses: path.courses.map((entry) => ({
        courseOrder: entry.course_order,
        course: {
          id: entry.course.id,
          title: entry.course.title,
          status: entry.course.status,
          videoDuration: entry.course.Video_duration,
          defaultDurationDays: entry.course.default_duration_days,
          durationDays: entry.duration_days,
          effectiveDurationDays: Math.max(
            1,
            entry.duration_days ?? entry.course.default_duration_days,
          ),
        },
        activeQuestionCount: questionsByCourse[entry.course.id] ?? 0,
        assignmentCount: Object.values(
          assignmentsByCourseStatus.get(entry.course.id) ?? {},
        ).reduce((sum, n) => sum + n, 0),
      })),
      stats,
    },
  };
}

export async function updatePath(id: string, patch: PathUpdateInput) {
  await requirePath(id);

  const path = await prisma.learningPath
    .update({
      where: { id },
      data: { ...(patch.name !== undefined ? { name: patch.name } : {}) },
      select: pathSelect,
    })
    .catch((error) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          "A learning path with this name already exists.",
        );
      }
      throw error;
    });

  return toPathDto(path);
}

export async function deletePath(id: string) {
  const path = await prisma.learningPath.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { userPaths: true } } },
  });

  if (!path) {
    throw new AppError(
      404,
      "LEARNING_PATH_NOT_FOUND",
      "The requested learning path was not found.",
    );
  }

  // UserLearningPath -> UserCourseAssignment cascades, so deleting an enrolled
  // path would erase every student's assignment rows for that path.
  if (path._count.userPaths > 0) {
    throw new AppError(
      409,
      "LEARNING_PATH_IN_USE",
      `${path._count.userPaths} student(s) are enrolled in "${path.name}". Unassign them before deleting the path.`,
    );
  }

  await prisma.learningPath.delete({ where: { id } });
}

/**
 * Replaces a path's ordered course list atomically. Removed courses have their
 * derived assignments stamped and (if still open) cancelled; kept courses keep
 * their `learning_path_course` row id so existing assignment links stay valid.
 * `durationDays` overrides the course default inside this path only; omitting
 * it keeps the current override, `null` clears it. Changes are not retroactive
 * — already-scheduled assignments keep their dates.
 */
export async function setPathCourses(id: string, input: SetPathCoursesInput) {
  await requirePath(id);

  const entries = input.courses;
  const courseIds = entries.map((entry) => entry.courseId);
  if (new Set(courseIds).size !== courseIds.length) {
    throw new AppError(400, "VALIDATION_ERROR", "courses[].courseId must be unique.");
  }

  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
    select: { id: true, title: true, default_duration_days: true },
  });

  if (courses.length !== courseIds.length) {
    const known = new Set(courses.map((c) => c.id));
    const missing = courseIds.filter((cid) => !known.has(cid));
    throw new AppError(
      400,
      "COURSE_NOT_FOUND",
      `Unknown course id(s): ${missing.join(", ")}.`,
    );
  }

  const currentRows = await prisma.learningPathCourse.findMany({
    where: { learning_path_id: id },
    select: { id: true, course_id: true, duration_days: true },
  });

  const currentMap = new Map(currentRows.map((row) => [row.course_id, row]));
  const nextSet = new Set(courseIds);

  const removedRowIds = currentRows
    .filter((row) => !nextSet.has(row.course_id))
    .map((row) => row.id);
  const keptCourseIds = currentRows
    .filter((row) => nextSet.has(row.course_id))
    .map((row) => row.course_id);

  let cancelledAssignments = 0;
  let durationUpdated = 0;

  const result = await prisma.$transaction(async (tx) => {
    if (removedRowIds.length > 0) {
      await tx.userCourseAssignment.updateMany({
        where: {
          learning_path_course_id: { in: removedRowIds },
          learning_path_course_removed_at: null,
        },
        data: { learning_path_course_removed_at: new Date() },
      });

      const cancel = await tx.userCourseAssignment.updateMany({
        where: {
          learning_path_course_id: { in: removedRowIds },
          status: { in: ["NOT_STARTED", "IN_PROGRESS"] },
        },
        data: { status: "CANCELLED" },
      });

      cancelledAssignments = cancel.count;

      await tx.learningPathCourse.deleteMany({
        where: { id: { in: removedRowIds } },
      });
    }

    // Shift remaining rows' orders far above any final value so the second pass
    // can assign 1..n without hitting the (learning_path_id, course_order) unique.
    if (keptCourseIds.length > 0) {
      await tx.learningPathCourse.updateMany({
        where: { learning_path_id: id },
        data: { course_order: { increment: 1000 } },
      });
    }

    const ordered: Array<{
      courseOrder: number;
      courseId: string;
      title: string;
      defaultDurationDays: number;
      durationDays: number | null;
      effectiveDurationDays: number;
    }> = [];

    for (let i = 0; i < entries.length; i++) {
      const { courseId, durationDays } = entries[i];
      const courseOrder = i + 1;
      const course = courses.find((c) => c.id === courseId)!;
      const current = currentMap.get(courseId);
      const override =
        durationDays === undefined ? (current?.duration_days ?? null) : durationDays;

      if (current) {
        const durationChanged = override !== current.duration_days;
        await tx.learningPathCourse.updateMany({
          where: { learning_path_id: id, course_id: courseId },
          data: {
            course_order: courseOrder,
            ...(durationChanged ? { duration_days: override } : {}),
          },
        });
        if (durationChanged) durationUpdated += 1;
      } else {
        await tx.learningPathCourse.create({
          data: {
            id: newId(),
            learning_path_id: id,
            course_id: courseId,
            course_order: courseOrder,
            duration_days: override,
          },
        });
      }

      ordered.push({
        courseOrder,
        courseId,
        title: course.title,
        defaultDurationDays: course.default_duration_days,
        durationDays: override,
        effectiveDurationDays: Math.max(
          1,
          override ?? course.default_duration_days,
        ),
      });
    }

    return {
      added: courseIds.filter((cid) => !currentMap.has(cid)).length,
      removed: removedRowIds.length,
      reordered: keptCourseIds.length,
      ordered,
    };
  });

  const path = await prisma.learningPath.findUnique({
    where: { id },
    select: pathSelect,
  });

  return {
    learningPath: { ...toPathDto(path!), courses: result.ordered },
    changes: {
      added: result.added,
      removed: result.removed,
      reordered: result.reordered,
      durationUpdated,
      cancelledAssignments,
    },
  };
}

/**
 * Syncs a path onto students. Existing course assignments are never duplicated
 * or reset: a non-cancelled assignment for a course is re-linked to the path
 * and keeps its status and dates, a cancelled one is revived with a fresh
 * schedule, and a course already owned by another path is skipped and reported
 * with that path's name. Only courses with no assignment yet create new rows.
 * Each student is processed in its own transaction so one bad user never rolls
 * back the others.
 */
export async function assignPathToStudents(
  id: string,
  userIds: string[],
  startDateInput?: string,
) {
  const path = await requirePath(id);

  const orderedCourses = await prisma.learningPathCourse.findMany({
    where: { learning_path_id: id },
    orderBy: { course_order: "asc" },
    select: {
      id: true,
      course_order: true,
      duration_days: true,
      course: {
        select: {
          id: true,
          title: true,
          default_duration_days: true,
        },
      },
    },
  });

  if (orderedCourses.length === 0) {
    throw new AppError(
      409,
      "PATH_HAS_NO_COURSES",
      "Add at least one course to this path before assigning it.",
    );
  }

  const uniqueUserIds = [...new Set(userIds)];
  const users = await prisma.user.findMany({
    where: { id: { in: uniqueUserIds } },
    select: { id: true, name: true },
  });

  const knownUserIds = new Set(users.map((u) => u.id));
  const missingUserIds = uniqueUserIds.filter((uid) => !knownUserIds.has(uid));
  if (missingUserIds.length > 0) {
    throw new AppError(
      400,
      "USER_NOT_FOUND",
      `Unknown user id(s): ${missingUserIds.join(", ")}.`,
    );
  }

  const startDate = startDateInput ?? todayUtc();
  const courseIds = orderedCourses.map((entry) => entry.course.id);

  type PathCourse = (typeof orderedCourses)[number];
  type Outcome =
    | {
        courseId: string;
        title: string;
        outcome: "SCHEDULED" | "REVIVED";
        startDate: string;
        dueDate: string;
      }
    | { courseId: string; title: string; outcome: "LINKED"; dueDate: string }
    | { courseId: string; title: string; outcome: "ALREADY_IN_PATH" }
    | {
        courseId: string;
        title: string;
        outcome: "SKIPPED_CONFLICT";
        pathId: string;
        pathName: string | null;
      };
  type Action =
    | { type: "create"; entry: PathCourse; duration: number; start: string; due: string }
    | {
        type: "revive";
        rowId: string;
        entry: PathCourse;
        duration: number;
        start: string;
        due: string;
      }
    | { type: "link"; rowId: string; entry: PathCourse };

  const results: Array<{
    userId: string;
    name: string;
    status: "ASSIGNED" | "UPDATED" | "NO_CHANGES";
    finalDueDate: string;
    scheduled: number;
    linked: number;
    revived: number;
    alreadyInPath: number;
    conflicts: number;
    courses: Outcome[];
  }> = [];

  for (const userId of uniqueUserIds) {
    const user = users.find((u) => u.id === userId)!;

    const outcome = await prisma.$transaction(async (tx) => {
      const existingRows = await tx.userCourseAssignment.findMany({
        where: { user_id: userId, course_id: { in: courseIds } },
        select: {
          id: true,
          course_id: true,
          status: true,
          due_date: true,
          learning_path_id: true,
          learning_path_course_id: true,
          learning_path_course_removed_at: true,
        },
      });

      const rowsByCourse = new Map<string, typeof existingRows>();
      for (const row of existingRows) {
        const bucket = rowsByCourse.get(row.course_id) ?? [];
        bucket.push(row);
        rowsByCourse.set(row.course_id, bucket);
      }

      const conflictPathIds = [
        ...new Set(
          existingRows
            .filter(
              (row) =>
                row.learning_path_course_id !== null &&
                row.learning_path_course_removed_at === null &&
                row.learning_path_id !== null &&
                row.learning_path_id !== id,
            )
            .map((row) => row.learning_path_id!),
        ),
      ];
      const conflictPaths =
        conflictPathIds.length > 0
          ? await tx.learningPath.findMany({
              where: { id: { in: conflictPathIds } },
              select: { id: true, name: true },
            })
          : [];
      const conflictPathNames = new Map(conflictPaths.map((p) => [p.id, p.name]));

      const enrollment = await tx.userLearningPath.findFirst({
        where: { user_id: userId, learning_path_id: id },
        select: { id: true },
      });

      const outcomes: Outcome[] = [];
      const actions: Action[] = [];
      let cursor = startDate;
      let finalDue = startDate;

      for (const entry of orderedCourses) {
        const courseId = entry.course.id;
        const title = entry.course.title;
        const candidates = rowsByCourse.get(courseId) ?? [];

        const activePathLink = candidates.find(
          (row) =>
            row.learning_path_course_id !== null &&
            row.learning_path_course_removed_at === null,
        );

        if (activePathLink) {
          const due = toDateOnly(activePathLink.due_date);
          finalDue = laterDay(finalDue, due);
          cursor = laterDay(cursor, addDays(due, 1));

          if (activePathLink.learning_path_id === id) {
            outcomes.push({ courseId, title, outcome: "ALREADY_IN_PATH" });
          } else {
            const otherPathId = activePathLink.learning_path_id ?? "";
            outcomes.push({
              courseId,
              title,
              outcome: "SKIPPED_CONFLICT",
              pathId: otherPathId,
              pathName: conflictPathNames.get(otherPathId) ?? null,
            });
          }
          continue;
        }

        const duration = Math.max(
          1,
          entry.duration_days ?? entry.course.default_duration_days,
        );
        const kept = [...candidates].sort(
          (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status],
        )[0];

        if (kept && kept.status !== "CANCELLED") {
          // Preserve the existing assignment exactly as-is; only attach the
          // path relationship for administrative reporting.
          const due = toDateOnly(kept.due_date);
          actions.push({ type: "link", rowId: kept.id, entry });
          outcomes.push({ courseId, title, outcome: "LINKED", dueDate: due });
          finalDue = laterDay(finalDue, due);
          cursor = laterDay(cursor, addDays(due, 1));
          continue;
        }

        const start = cursor;
        const due = addDays(start, duration - 1);
        if (kept) {
          actions.push({
            type: "revive",
            rowId: kept.id,
            entry,
            duration,
            start,
            due,
          });
          outcomes.push({
            courseId,
            title,
            outcome: "REVIVED",
            startDate: start,
            dueDate: due,
          });
        } else {
          actions.push({ type: "create", entry, duration, start, due });
          outcomes.push({
            courseId,
            title,
            outcome: "SCHEDULED",
            startDate: start,
            dueDate: due,
          });
        }
        finalDue = laterDay(finalDue, due);
        cursor = addDays(due, 1);
      }

      if (actions.length === 0) {
        return {
          status: "NO_CHANGES" as const,
          outcomes,
          finalDue,
        };
      }

      const newEnrollment = !enrollment;
      let userLearningPathId = enrollment?.id;
      if (!userLearningPathId) {
        const created = await tx.userLearningPath.create({
          data: {
            id: newId(),
            user_id: userId,
            learning_path_id: id,
            assigned_at: parseDateOnly(startDate),
          },
          select: { id: true },
        });
        userLearningPathId = created.id;
      }

      for (const action of actions) {
        if (action.type === "link") {
          await tx.userCourseAssignment.update({
            where: { id: action.rowId },
            data: {
              user_learning_path_id: userLearningPathId,
              learning_path_id: id,
              learning_path_course_id: action.entry.id,
              learning_path_course_removed_at: null,
            },
          });
          continue;
        }

        const schedule = {
          user_learning_path_id: userLearningPathId,
          learning_path_id: id,
          learning_path_course_id: action.entry.id,
          learning_path_course_removed_at: null,
          duration_days: action.duration,
          start_date: parseDateOnly(action.start),
          due_date: parseDateOnly(action.due),
          status: "NOT_STARTED" as const,
        };

        if (action.type === "revive") {
          await tx.userCourseAssignment.update({
            where: { id: action.rowId },
            data: { ...schedule, started_at: null, completed_at: null },
          });
        } else {
          await tx.userCourseAssignment.create({
            data: {
              id: newId(),
              user_id: userId,
              course_id: action.entry.course.id,
              ...schedule,
            },
          });
        }
      }

      return {
        status: newEnrollment ? ("ASSIGNED" as const) : ("UPDATED" as const),
        outcomes,
        finalDue,
      };
    });

    const counts = { scheduled: 0, linked: 0, revived: 0, alreadyInPath: 0, conflicts: 0 };
    for (const item of outcome.outcomes) {
      if (item.outcome === "SCHEDULED") counts.scheduled += 1;
      else if (item.outcome === "LINKED") counts.linked += 1;
      else if (item.outcome === "REVIVED") counts.revived += 1;
      else if (item.outcome === "ALREADY_IN_PATH") counts.alreadyInPath += 1;
      else counts.conflicts += 1;
    }

    results.push({
      userId,
      name: user.name,
      status: outcome.status,
      finalDueDate: outcome.finalDue,
      ...counts,
      courses: outcome.outcomes,
    });
  }

  const summary = results.reduce(
    (acc, item) => {
      acc.scheduledCourses += item.scheduled;
      acc.linkedCourses += item.linked;
      acc.revivedCourses += item.revived;
      acc.alreadyInPathCourses += item.alreadyInPath;
      acc.conflicts += item.conflicts;
      return acc;
    },
    {
      assignedUsers: results.filter((r) => r.status === "ASSIGNED").length,
      updatedUsers: results.filter((r) => r.status === "UPDATED").length,
      unchangedUsers: results.filter((r) => r.status === "NO_CHANGES").length,
      scheduledCourses: 0,
      linkedCourses: 0,
      revivedCourses: 0,
      alreadyInPathCourses: 0,
      conflicts: 0,
    },
  );

  return {
    learningPath: { id: path.id, name: path.name },
    requested: uniqueUserIds.length,
    startDate,
    summary,
    users: results,
  };
}

/**
 * Assigns a path to every ACTIVE STUDENT matching the given profile filters.
 * Filter types combine with AND (gender AND jobs AND branches); values inside
 * jobNames/branchNames combine with OR. Names are matched case-insensitively
 * and must all exist.
 */
export async function assignPathByFilters(input: AssignByInput) {
  const path = await requirePath(input.learningPathId);

  const [jobs, branches] = await Promise.all([
    input.jobNames
      ? prisma.job.findMany({
          where: { name: { in: input.jobNames, mode: "insensitive" } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    input.branchNames
      ? prisma.branch.findMany({
          where: { name: { in: input.branchNames, mode: "insensitive" } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  const problems: string[] = [];
  if (input.jobNames) {
    const known = new Set(jobs.map((job) => job.name.toLowerCase()));
    const unknown = input.jobNames.filter((name) => !known.has(name.toLowerCase()));
    if (unknown.length > 0) {
      problems.push(`Unknown job name(s): ${unknown.join(", ")}.`);
    }
  }
  if (input.branchNames) {
    const known = new Set(branches.map((branch) => branch.name.toLowerCase()));
    const unknown = input.branchNames.filter(
      (name) => !known.has(name.toLowerCase()),
    );
    if (unknown.length > 0) {
      problems.push(`Unknown branch name(s): ${unknown.join(", ")}.`);
    }
  }
  if (problems.length > 0) {
    throw new AppError(404, "FILTER_NOT_FOUND", problems.join(" "));
  }

  const students = await prisma.user.findMany({
    where: {
      role: "STUDENT",
      status: "ACTIVE",
      ...(input.gender ? { gender: input.gender } : {}),
      ...(jobs.length > 0 ? { jobId: { in: jobs.map((job) => job.id) } } : {}),
      ...(branches.length > 0
        ? { branchId: { in: branches.map((branch) => branch.id) } }
        : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true },
  });

  const assignment = await assignPathToStudents(
    path.id,
    students.map((student) => student.id),
    input.startDate,
  );

  return {
    filters: {
      gender: input.gender ?? null,
      jobNames: input.jobNames ?? [],
      branchNames: input.branchNames ?? [],
    },
    matchedUsers: students.length,
    ...assignment,
  };
}

/**
 * Returns the set of user IDs that are enrolled in a learning path.
 */
export async function getPathAssignedUserIds(pathId: string): Promise<string[]> {
  const userPaths = await prisma.userLearningPath.findMany({
    where: { learning_path_id: pathId },
    select: { user_id: true },
  });
  return userPaths.map((up) => up.user_id);
}

/**
 * Students who can still be assigned to this learning path. Enrolment has no
 * cancelled state — unlinking a user deletes the row — so "not in the path"
 * alone is the eligibility rule. Filters match GET /students.
 */
export async function listPathNotAssignedUsers(pathId: string, filter: StudentFilterQuery) {
  await requirePath(pathId);

  const where = studentWhere(filter);
  where.userLearningPaths = { none: { learning_path_id: pathId } };

  const [total, students] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: studentSelect,
    }),
  ]);

  return { students, meta: buildMeta(total, filter) };
}
