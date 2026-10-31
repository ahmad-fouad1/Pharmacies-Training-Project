import { Prisma } from "@prisma/client";
import type { AssignmentStatus } from "@prisma/client";

import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import { recalcAllPerformanceScores } from "../learning-stats/learning-stats.service";
import type {
  CourseCreateInput,
  CourseFilterQuery,
  CourseUpdateInput,
} from "./course.schemas";
import type { StudentFilterQuery } from "../students/student.schemas";
import { studentSelect, studentWhere } from "../students/student.service";

const courseSelect = {
  id: true,
  title: true,
  description: true,
  thumbnailUrl: true,
  videoUrl: true,
  Video_duration: true,
  default_duration_days: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

type CourseRecord = Prisma.CourseGetPayload<{ select: typeof courseSelect }>;

/** The DB columns keep their legacy names; the API never exposes them. */
function toCourseDto(course: CourseRecord) {
  return {
    id: course.id,
    title: course.title,
    description: course.description,
    thumbnailUrl: course.thumbnailUrl,
    videoUrl: course.videoUrl,
    videoDuration: course.Video_duration,
    defaultDurationDays: course.default_duration_days,
    status: course.status,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
  };
}

function rethrowDuplicate(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new AppError(
      409,
      "DUPLICATE_RESOURCE",
      "A course with this title already exists.",
    );
  }
  throw error;
}

export async function requireCourse(id: string) {
  const course = await prisma.course.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!course) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

  return course;
}

export async function createCourse(input: CourseCreateInput) {
  const course = await prisma.course
    .create({
      data: {
        id: newId(),
        title: input.title,
        description: input.description ?? null,
        thumbnailUrl: input.thumbnailUrl ?? null,
        videoUrl: input.videoUrl ?? null,
        Video_duration: input.videoDuration ?? null,
        default_duration_days: input.defaultDurationDays,
        status: input.status,
      },
      select: courseSelect,
    })
    .catch(rethrowDuplicate);

  // A newly PUBLISHED course changes the consistency-bonus denominator (k),
  // so stored scores must be recalculated.
  if (course.status === "PUBLISHED") {
    await recalcAllPerformanceScores();
  }

  return toCourseDto(course);
}

export async function listCourses(filter: CourseFilterQuery) {
  const where: Prisma.CourseWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.search) where.title = { contains: filter.search, mode: "insensitive" };

  const [total, courses] = await Promise.all([
    prisma.course.count({ where }),
    prisma.course.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: toSkip(filter),
      take: filter.pageSize,
      select: { ...courseSelect, _count: { select: { assignments: true } } },
    }),
  ]);

  return {
    courses: courses.map(({ _count, ...record }) => ({
      ...toCourseDto(record),
      assignmentCount: _count.assignments,
    })),
    meta: buildMeta(total, filter),
  };
}

export async function getCourseById(id: string) {
  const course = await prisma.course.findUnique({
    where: { id },
    select: {
      ...courseSelect,
      _count: { select: { assignments: true, questions: true, submissions: true } },
      learningPathCourses: {
        orderBy: { course_order: "asc" },
        select: { course_order: true, learningPath: { select: { id: true, name: true } } },
      },
    },
  });

  if (!course) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

  const [checkpoints, assignmentsByStatus] = await Promise.all([
    prisma.courseQuestion.groupBy({
      by: ["checkpoint"],
      where: { courseId: id, isActive: true },
      _count: { checkpoint: true },
      orderBy: { checkpoint: "asc" },
    }),
    prisma.userCourseAssignment.groupBy({
      by: ["status"],
      where: { course_id: id },
      _count: { id: true },
    }),
  ]);

  const counted = Object.fromEntries(
    assignmentsByStatus.map((row) => [row.status, row._count.id]),
  ) as Partial<Record<AssignmentStatus, number>>;

  const { _count, learningPathCourses, ...record } = course;

  return {
    ...toCourseDto(record),
    learningPaths: learningPathCourses.map((entry) => ({
      ...entry.learningPath,
      courseOrder: entry.course_order,
    })),
    stats: {
      assignmentCount: _count.assignments,
      questionCount: _count.questions,
      submissionCount: _count.submissions,
      notStartedAssignments: counted.NOT_STARTED ?? 0,
      inProgressAssignments: counted.IN_PROGRESS ?? 0,
      completedAssignments: counted.COMPLETED ?? 0,
      cancelledAssignments: 0, // hidden assignments are filtered out and not counted
      activeCheckpoints: checkpoints.map((row) => row.checkpoint),
    },
  };
}

/**
 * Returns the set of user IDs that have (non-hidden) assignments for a course.
 */
export async function getCourseAssignedUserIds(courseId: string): Promise<string[]> {
  const assignments = await prisma.userCourseAssignment.findMany({
    where: {
      course_id: courseId,
      hidden: false,
    },
    select: { user_id: true },
  });
  return assignments.map((a) => a.user_id);
}

/**
 * Students who can still be assigned to this course: students with no
 * non-hidden assignment for it, so a hidden one makes them eligible again.
 * Filters are the same as GET /students, and `meta.total` counts only matches.
 */
export async function listCourseNotAssignedUsers(courseId: string, filter: StudentFilterQuery) {
  await requireCourse(courseId);

  const where = studentWhere(filter);
  where.courseAssignments = {
    none: { course_id: courseId, hidden: false },
  };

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

export async function updateCourse(id: string, patch: CourseUpdateInput) {
  const existing = await prisma.course.findUnique({
    where: { id },
    select: { status: true },
  });
  if (!existing) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

  const data: Prisma.CourseUpdateInput = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.thumbnailUrl !== undefined) data.thumbnailUrl = patch.thumbnailUrl;
  if (patch.videoUrl !== undefined) data.videoUrl = patch.videoUrl;
  if (patch.videoDuration !== undefined) data.Video_duration = patch.videoDuration;
  if (patch.defaultDurationDays !== undefined) {
    data.default_duration_days = patch.defaultDurationDays;
  }
  if (patch.status !== undefined) data.status = patch.status;

  const course = await prisma.course
    .update({ where: { id }, data, select: courseSelect })
    .catch(rethrowDuplicate);

  // Status transitions change the consistency-bonus denominator (k), so
  // stored scores must be recalculated.
  const statusChanged =
    patch.status !== undefined && patch.status !== existing.status;
  if (statusChanged) {
    await recalcAllPerformanceScores();
  }

  return toCourseDto(course);
}

export async function deleteCourse(id: string) {
  const course = await prisma.course.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      status: true,
      _count: {
        select: {
          assignments: true,
          submissions: true,
          learningPathCourses: true,
        },
      },
    },
  });

  if (!course) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

  const answeredQuestions = await prisma.questionSubmission.count({
    where: { question: { courseId: id } },
  });

  // Course -> assignment/question/submission/learning_path_course relations all
  // cascade, so a hard delete would silently erase student history and quietly
  // remove the course from every learning path that lists it.
  const blockers: string[] = [];
  if (course._count.assignments > 0) {
    blockers.push(`${course._count.assignments} assignment(s)`);
  }
  if (course._count.submissions > 0) {
    blockers.push(`${course._count.submissions} submission(s)`);
  }
  if (answeredQuestions > 0) {
    blockers.push(`${answeredQuestions} answered question(s)`);
  }
  if (course._count.learningPathCourses > 0) {
    blockers.push(
      `${course._count.learningPathCourses} learning-path listing(s) (${course.title} appears in a path order)`,
    );
  }

  if (blockers.length > 0 || course.status !== "DRAFT") {
    throw new AppError(
      409,
      "COURSE_NOT_DELETABLE",
      `${course.status !== "DRAFT" ? `"${course.title}" is ${course.status}` : `"${course.title}" is referenced by`} ${blockers.join(", ")}. Remove those references or set status to ARCHIVED instead of deleting.`,
    );
  }

  await prisma.course.delete({ where: { id } });
}
