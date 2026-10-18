import { Prisma, type AssignmentStatus } from "@prisma/client";

import {
  addDays,
  dayDifference,
  isOverdue,
  parseDateOnly,
  toDateOnly,
  todayUtc,
} from "../../lib/dates";
import { newId } from "../../lib/ids";
import { buildMeta, toSkip } from "../../lib/pagination";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error";
import {
  MAX_ASSIGNMENT_DURATION_DAYS,
  type AnswerSubmissionInput,
  type AssignmentCreateInput,
  type AssignmentFilterQuery,
  type AssignmentQuestionsQuery,
  type AssignmentUpdateInput,
  type CourseAssignByInput,
  type MyAssignmentFilterQuery,
} from "./assignment.schemas";

const OPEN_STATUSES = ["NOT_STARTED", "IN_PROGRESS"] as const;

/** Lower number = the row that best represents the user's current state with a course. */
const ROW_PRIORITY: Record<AssignmentStatus, number> = {
  IN_PROGRESS: 0,
  NOT_STARTED: 1,
  COMPLETED: 2,
  CANCELLED: 3,
};

/** COMPLETED is terminal; cancelling is the only way out of a live assignment. */
const ALLOWED_TRANSITIONS: Record<AssignmentStatus, AssignmentStatus[]> = {
  NOT_STARTED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: ["NOT_STARTED"],
};

function isOpenStatus(status: AssignmentStatus): boolean {
  return status === "NOT_STARTED" || status === "IN_PROGRESS";
}

function assignmentNotFound() {
  return new AppError(
    404,
    "ASSIGNMENT_NOT_FOUND",
    "The requested assignment was not found.",
  );
}

function activePathLinkFilter() {
  return {
    learning_path_course_id: { not: null },
    learning_path_course_removed_at: null,
  } satisfies Prisma.UserCourseAssignmentWhereInput;
}

type Schedule = { startDate: string; durationDays: number; dueDate: string };

function scheduleFromInput(
  startInput: string | undefined,
  durationInput: number | undefined,
  dueInput: string | undefined,
  fallbackDurationDays: number,
): Schedule {
  const startDate = startInput ?? todayUtc();

  if (dueInput !== undefined) {
    const span = dayDifference(startDate, dueInput);
    if (span < 0) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "dueDate cannot be earlier than the start date.",
      );
    }
    if (span + 1 > MAX_ASSIGNMENT_DURATION_DAYS) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `The span between the start date and dueDate cannot exceed ${MAX_ASSIGNMENT_DURATION_DAYS} days.`,
      );
    }
    return { startDate, durationDays: span + 1, dueDate: dueInput };
  }

  const durationDays = durationInput ?? fallbackDurationDays;
  return { startDate, durationDays, dueDate: addDays(startDate, durationDays - 1) };
}

const adminSelect = {
  id: true,
  user_id: true,
  course_id: true,
  duration_days: true,
  start_date: true,
  due_date: true,
  status: true,
  started_at: true,
  completed_at: true,
  learning_path_course_id: true,
  learning_path_course_removed_at: true,
  user: {
    select: {
      id: true,
      name: true,
      job: { select: { id: true, name: true } },
      branch: { select: { id: true, name: true } },
    },
  },
  course: {
    select: {
      id: true,
      title: true,
      status: true,
      Video_duration: true,
      default_duration_days: true,
    },
  },
  userLearningPath: {
    select: { learningPath: { select: { id: true, name: true } } },
  },
  learningPathCourseByPath: { select: { course_order: true } },
} as const;

type AdminAssignmentRecord = Prisma.UserCourseAssignmentGetPayload<{
  select: typeof adminSelect;
}>;

function toAdminDto(record: AdminAssignmentRecord) {
  const hasActivePathLink =
    record.learning_path_course_id !== null &&
    record.learning_path_course_removed_at === null;
  const pathLink = record.userLearningPath?.learningPath ?? null;

  return {
    id: record.id,
    userId: record.user_id,
    user: record.user,
    courseId: record.course_id,
    course: {
      id: record.course.id,
      title: record.course.title,
      status: record.course.status,
      videoDuration: record.course.Video_duration,
      defaultDurationDays: record.course.default_duration_days,
    },
    durationDays: record.duration_days,
    startDate: toDateOnly(record.start_date),
    dueDate: toDateOnly(record.due_date),
    status: record.status,
    startedAt: record.started_at,
    completedAt: record.completed_at,
    overdue: isOpenStatus(record.status) && isOverdue(record.due_date),
    learningPath:
      hasActivePathLink && pathLink
        ? {
            id: pathLink.id,
            name: pathLink.name,
            courseOrder: record.learningPathCourseByPath?.course_order ?? null,
          }
        : null,
    pathLinkRemovedAt: record.learning_path_course_removed_at,
  };
}

const studentSelect = {
  id: true,
  user_id: true,
  course_id: true,
  duration_days: true,
  start_date: true,
  due_date: true,
  status: true,
  started_at: true,
  completed_at: true,
  course: {
    select: {
      id: true,
      title: true,
      description: true,
      thumbnailUrl: true,
      videoUrl: true,
      Video_duration: true,
      status: true,
    },
  },
} as const;

type StudentAssignmentRecord = Prisma.UserCourseAssignmentGetPayload<{
  select: typeof studentSelect;
}>;

/** Deliberately omits every learning-path field: students only see their course work. */
function toStudentDto(record: StudentAssignmentRecord) {
  return {
    id: record.id,
    courseId: record.course_id,
    course: {
      id: record.course.id,
      title: record.course.title,
      description: record.course.description,
      thumbnailUrl: record.course.thumbnailUrl,
      videoUrl: record.course.videoUrl,
      videoDuration: record.course.Video_duration,
      status: record.course.status,
    },
    durationDays: record.duration_days,
    startDate: toDateOnly(record.start_date),
    dueDate: toDateOnly(record.due_date),
    status: record.status,
    startedAt: record.started_at,
    completedAt: record.completed_at,
    overdue: isOpenStatus(record.status) && isOverdue(record.due_date),
  };
}

type CheckpointProgress = {
  checkpoint: number;
  totalQuestions: number;
  answeredQuestions: number;
  correctAnswers: number;
};

async function detailedProgress(userId: string, courseId: string) {
  const questions = await prisma.courseQuestion.findMany({
    where: { courseId, isActive: true },
    orderBy: [{ checkpoint: "asc" }, { createdAt: "asc" }],
    select: { id: true, checkpoint: true },
  });

  const submissions =
    questions.length === 0
      ? []
      : await prisma.questionSubmission.findMany({
          where: { userId, questionId: { in: questions.map((q) => q.id) } },
          select: { questionId: true, isCorrect: true },
        });

  const isCorrectById = new Map(
    submissions.map((submission) => [submission.questionId, submission.isCorrect]),
  );

  const buckets = new Map<number, CheckpointProgress>();
  for (const question of questions) {
    const bucket = buckets.get(question.checkpoint) ?? {
      checkpoint: question.checkpoint,
      totalQuestions: 0,
      answeredQuestions: 0,
      correctAnswers: 0,
    };
    bucket.totalQuestions += 1;

    const isCorrect = isCorrectById.get(question.id);
    if (isCorrect !== undefined) {
      bucket.answeredQuestions += 1;
      if (isCorrect) bucket.correctAnswers += 1;
    }
    buckets.set(question.checkpoint, bucket);
  }

  return {
    totalQuestions: questions.length,
    answeredQuestions: submissions.length,
    correctAnswers: submissions.filter((submission) => submission.isCorrect).length,
    byCheckpoint: [...buckets.values()].sort((a, b) => a.checkpoint - b.checkpoint),
  };
}

async function batchCourseProgress(userId: string, courseIds: string[]) {
  const uniqueCourseIds = [...new Set(courseIds)];
  const progress = new Map<
    string,
    { totalQuestions: number; answeredQuestions: number; correctAnswers: number }
  >();

  if (uniqueCourseIds.length === 0) return progress;

  const questions = await prisma.courseQuestion.findMany({
    where: { courseId: { in: uniqueCourseIds }, isActive: true },
    select: { id: true, courseId: true },
  });

  const submissions =
    questions.length === 0
      ? []
      : await prisma.questionSubmission.findMany({
          where: { userId, questionId: { in: questions.map((q) => q.id) } },
          select: { questionId: true, isCorrect: true },
        });

  const answeredIds = new Set(submissions.map((submission) => submission.questionId));
  const correctIds = new Set(
    submissions.filter((submission) => submission.isCorrect).map((s) => s.questionId),
  );

  for (const courseId of uniqueCourseIds) {
    const courseQuestions = questions.filter((question) => question.courseId === courseId);
    progress.set(courseId, {
      totalQuestions: courseQuestions.length,
      answeredQuestions: courseQuestions.filter((q) => answeredIds.has(q.id)).length,
      correctAnswers: courseQuestions.filter((q) => correctIds.has(q.id)).length,
    });
  }

  return progress;
}

async function loadSubmissionSummary(userId: string, courseId: string) {
  const submission = await prisma.courseSubmission.findUnique({
    where: { userId_courseId: { userId, courseId } },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      attachments: {
        select: {
          id: true,
          type: true,
          fileName: true,
          mimeType: true,
          fileSizeBytes: true,
          durationSeconds: true,
          createdAt: true,
        },
      },
      review: {
        select: { grade: true, textReview: true, createdAt: true, updatedAt: true },
      },
    },
  });

  if (!submission) {
    return {
      submitted: false,
      status: null,
      submittedAt: null,
      attachments: [],
      review: null,
    };
  }

  return {
    submitted: true,
    status: submission.status,
    submittedAt: submission.submittedAt,
    attachments: submission.attachments,
    review: submission.review
      ? {
          grade: submission.review.grade.toNumber(),
          textReview: submission.review.textReview,
          createdAt: submission.review.createdAt,
          updatedAt: submission.review.updatedAt,
        }
      : null,
  };
}

async function loadAdminAssignment(id: string) {
  const assignment = await prisma.userCourseAssignment.findUnique({
    where: { id },
    select: adminSelect,
  });
  if (!assignment) throw assignmentNotFound();
  return assignment;
}

async function loadOwnAssignment(userId: string, id: string) {
  const assignment = await prisma.userCourseAssignment.findUnique({
    where: { id },
    select: studentSelect,
  });
  if (!assignment || assignment.user_id !== userId) throw assignmentNotFound();
  return assignment;
}

// ---------------------------------------------------------------------------
// Admin endpoints
// ---------------------------------------------------------------------------

export async function createAssignment(input: AssignmentCreateInput) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true },
  });
  if (!user) {
    throw new AppError(400, "USER_NOT_FOUND", `Unknown user id: ${input.userId}.`);
  }

  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, title: true, default_duration_days: true },
  });
  if (!course) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

  const schedule = scheduleFromInput(
    input.startDate,
    input.durationDays,
    input.dueDate,
    course.default_duration_days,
  );

  const assignment = await prisma.$transaction(async (tx) => {
    const activePathLink = await tx.userCourseAssignment.findFirst({
      where: {
        user_id: input.userId,
        course_id: input.courseId,
        ...activePathLinkFilter(),
      },
      select: {
        userLearningPath: {
          select: { learningPath: { select: { id: true, name: true } } },
        },
      },
    });

    if (activePathLink) {
      const pathName =
        activePathLink.userLearningPath?.learningPath.name ?? "a learning path";
      throw new AppError(
        409,
        "COURSE_IN_LEARNING_PATH",
        `This course is already assigned through the learning path "${pathName}". Assign the learning path instead of a direct assignment.`,
      );
    }

    const openAssignment = await tx.userCourseAssignment.findFirst({
      where: {
        user_id: input.userId,
        course_id: input.courseId,
        status: { in: [...OPEN_STATUSES] },
      },
      select: { id: true, status: true },
    });

    if (openAssignment) {
      throw new AppError(
        409,
        "ASSIGNMENT_ALREADY_OPEN",
        `This student already has an open (${openAssignment.status}) assignment for this course.`,
      );
    }

    return tx.userCourseAssignment.create({
      data: {
        id: newId(),
        user_id: input.userId,
        course_id: input.courseId,
        duration_days: schedule.durationDays,
        start_date: parseDateOnly(schedule.startDate),
        due_date: parseDateOnly(schedule.dueDate),
        status: "NOT_STARTED",
      },
      select: adminSelect,
    });
  });

  return toAdminDto(assignment);
}

const SUMMARY_KEY_BY_OUTCOME = {
  ASSIGNED: "assigned",
  REVIVED: "revived",
  UNCHANGED: "unchanged",
  CONFLICT: "conflicts",
} as const;

export async function assignCourseByFilters(input: CourseAssignByInput) {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { id: true, title: true, default_duration_days: true },
  });
  if (!course) {
    throw new AppError(404, "COURSE_NOT_FOUND", "The requested course was not found.");
  }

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

  const schedule = scheduleFromInput(
    input.startDate,
    input.durationDays,
    input.dueDate,
    course.default_duration_days,
  );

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
    select: { id: true, name: true },
  });

  type Outcome =
    | { outcome: "ASSIGNED"; startDate: string; dueDate: string }
    | { outcome: "REVIVED"; startDate: string; dueDate: string }
    | { outcome: "UNCHANGED"; dueDate: string }
    | { outcome: "CONFLICT"; pathId: string; pathName: string | null };

  const summary = { assigned: 0, revived: 0, unchanged: 0, conflicts: 0 };
  const users: Array<{ userId: string; name: string } & Outcome> = [];

  for (const student of students) {
    const outcome: Outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.userCourseAssignment.findMany({
        where: { user_id: student.id, course_id: course.id },
        select: {
          id: true,
          status: true,
          due_date: true,
          learning_path_id: true,
          learning_path_course_id: true,
          learning_path_course_removed_at: true,
        },
      });

      const activePathLink = rows.find(
        (row) =>
          row.learning_path_course_id !== null &&
          row.learning_path_course_removed_at === null,
      );
      if (activePathLink) {
        const path = activePathLink.learning_path_id
          ? await tx.learningPath.findUnique({
              where: { id: activePathLink.learning_path_id },
              select: { id: true, name: true },
            })
          : null;
        return {
          outcome: "CONFLICT" as const,
          pathId: path?.id ?? activePathLink.learning_path_id ?? "",
          pathName: path?.name ?? null,
        };
      }

      const kept = [...rows].sort(
        (a, b) => ROW_PRIORITY[a.status] - ROW_PRIORITY[b.status],
      )[0];

      if (kept && kept.status !== "CANCELLED") {
        return { outcome: "UNCHANGED" as const, dueDate: toDateOnly(kept.due_date) };
      }

      const data = {
        duration_days: schedule.durationDays,
        start_date: parseDateOnly(schedule.startDate),
        due_date: parseDateOnly(schedule.dueDate),
        status: "NOT_STARTED" as const,
      };

      if (kept) {
        await tx.userCourseAssignment.update({
          where: { id: kept.id },
          data: {
            ...data,
            started_at: null,
            completed_at: null,
            user_learning_path_id: null,
            learning_path_id: null,
            learning_path_course_id: null,
            learning_path_course_removed_at: null,
          },
        });
        return {
          outcome: "REVIVED" as const,
          startDate: schedule.startDate,
          dueDate: schedule.dueDate,
        };
      }

      await tx.userCourseAssignment.create({
        data: {
          id: newId(),
          user_id: student.id,
          course_id: course.id,
          ...data,
        },
      });
      return {
        outcome: "ASSIGNED" as const,
        startDate: schedule.startDate,
        dueDate: schedule.dueDate,
      };
    });

    summary[SUMMARY_KEY_BY_OUTCOME[outcome.outcome]] += 1;
    users.push({ userId: student.id, name: student.name, ...outcome });
  }

  return {
    course: { id: course.id, title: course.title },
    filters: {
      gender: input.gender ?? null,
      jobNames: input.jobNames ?? [],
      branchNames: input.branchNames ?? [],
    },
    matchedUsers: students.length,
    summary,
    users,
  };
}

export async function listAssignments(filter: AssignmentFilterQuery) {
  const conditions: Prisma.UserCourseAssignmentWhereInput[] = [];

  if (filter.userId) conditions.push({ user_id: filter.userId });
  if (filter.courseId) conditions.push({ course_id: filter.courseId });
  if (filter.status) conditions.push({ status: filter.status });

  if (filter.overdue === true) {
    conditions.push({
      status: { in: [...OPEN_STATUSES] },
      due_date: { lt: parseDateOnly(todayUtc()) },
    });
  } else if (filter.overdue === false) {
    conditions.push({
      OR: [
        { status: { notIn: [...OPEN_STATUSES] } },
        { due_date: { gte: parseDateOnly(todayUtc()) } },
      ],
    });
  }

  const where: Prisma.UserCourseAssignmentWhereInput =
    conditions.length > 0 ? { AND: conditions } : {};

  const [total, assignments] = await Promise.all([
    prisma.userCourseAssignment.count({ where }),
    prisma.userCourseAssignment.findMany({
      where,
      orderBy: [{ due_date: "asc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: adminSelect,
    }),
  ]);

  return {
    assignments: assignments.map(toAdminDto),
    meta: buildMeta(total, filter),
  };
}

export async function getAssignmentById(id: string) {
  const assignment = await loadAdminAssignment(id);

  const [progress, submission] = await Promise.all([
    detailedProgress(assignment.user_id, assignment.course_id),
    loadSubmissionSummary(assignment.user_id, assignment.course_id),
  ]);

  return { ...toAdminDto(assignment), progress, submission };
}

export async function updateAssignment(id: string, patch: AssignmentUpdateInput) {
  const current = await prisma.userCourseAssignment.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      duration_days: true,
      start_date: true,
      due_date: true,
      started_at: true,
    },
  });
  if (!current) throw assignmentNotFound();

  const hasScheduleEdit =
    patch.startDate !== undefined ||
    patch.durationDays !== undefined ||
    patch.dueDate !== undefined;

  if (hasScheduleEdit && current.status !== "NOT_STARTED") {
    throw new AppError(
      409,
      "SCHEDULE_LOCKED",
      `The schedule can only be edited while the assignment is NOT_STARTED (current status: ${current.status}).`,
    );
  }

  const data: Prisma.UserCourseAssignmentUpdateInput = {};

  if (hasScheduleEdit) {
    const schedule = scheduleFromInput(
      patch.startDate ?? toDateOnly(current.start_date),
      patch.durationDays,
      patch.dueDate,
      current.duration_days,
    );
    data.start_date = parseDateOnly(schedule.startDate);
    data.duration_days = schedule.durationDays;
    data.due_date = parseDateOnly(schedule.dueDate);
  }

  if (patch.status !== undefined && patch.status !== current.status) {
    const allowed = ALLOWED_TRANSITIONS[current.status];
    if (!allowed.includes(patch.status)) {
      const suffix =
        allowed.length > 0
          ? ` Allowed from ${current.status}: ${allowed.join(", ")}.`
          : ` ${current.status} is a final status.`;
      throw new AppError(
        409,
        "INVALID_STATUS_TRANSITION",
        `Cannot move an assignment from ${current.status} to ${patch.status}.${suffix}`,
      );
    }

    data.status = patch.status;
    if (patch.status === "IN_PROGRESS") {
      data.started_at = current.started_at ?? new Date();
    } else if (patch.status === "COMPLETED") {
      data.completed_at = new Date();
    } else if (patch.status === "NOT_STARTED") {
      // Re-opening a cancelled assignment restarts it cleanly.
      data.started_at = null;
      data.completed_at = null;
    }
  }

  await prisma.userCourseAssignment.update({ where: { id }, data });
  return getAssignmentById(id);
}

// ---------------------------------------------------------------------------
// Student endpoints
// ---------------------------------------------------------------------------

export async function listMyAssignments(
  userId: string,
  filter: MyAssignmentFilterQuery,
) {
  const where: Prisma.UserCourseAssignmentWhereInput = { user_id: userId };
  if (filter.status) where.status = filter.status;

  const [total, assignments] = await Promise.all([
    prisma.userCourseAssignment.count({ where }),
    prisma.userCourseAssignment.findMany({
      where,
      orderBy: [{ due_date: "asc" }, { id: "asc" }],
      skip: toSkip(filter),
      take: filter.pageSize,
      select: studentSelect,
    }),
  ]);

  const progress = await batchCourseProgress(
    userId,
    assignments.map((assignment) => assignment.course_id),
  );

  return {
    assignments: assignments.map((assignment) => ({
      ...toStudentDto(assignment),
      progress: progress.get(assignment.course_id),
    })),
    meta: buildMeta(total, filter),
  };
}

export async function getMyAssignmentDetail(userId: string, id: string) {
  const assignment = await loadOwnAssignment(userId, id);

  const [progress, submission] = await Promise.all([
    detailedProgress(userId, assignment.course_id),
    loadSubmissionSummary(userId, assignment.course_id),
  ]);

  return { ...toStudentDto(assignment), progress, submission };
}

export async function startMyAssignment(userId: string, id: string) {
  const assignment = await loadOwnAssignment(userId, id);

  if (assignment.status === "IN_PROGRESS") {
    return getMyAssignmentDetail(userId, id);
  }

  if (assignment.status !== "NOT_STARTED") {
    throw new AppError(
      409,
      "ASSIGNMENT_NOT_STARTABLE",
      `Only NOT_STARTED assignments can be started (current status: ${assignment.status}).`,
    );
  }

  if (assignment.course.status !== "PUBLISHED") {
    throw new AppError(
      409,
      "COURSE_NOT_AVAILABLE",
      "This course is not published and cannot be started yet.",
    );
  }

  await prisma.userCourseAssignment.update({
    where: { id },
    data: { status: "IN_PROGRESS", started_at: new Date() },
  });

  return getMyAssignmentDetail(userId, id);
}

export async function listMyAssignmentQuestions(
  userId: string,
  id: string,
  query: AssignmentQuestionsQuery,
) {
  const assignment = await loadOwnAssignment(userId, id);

  const questions = await prisma.courseQuestion.findMany({
    where: {
      courseId: assignment.course_id,
      isActive: true,
      ...(query.checkpoint !== undefined ? { checkpoint: query.checkpoint } : {}),
    },
    orderBy: [{ checkpoint: "asc" }, { createdAt: "asc" }],
    select: { id: true, questionText: true, choices: true, checkpoint: true },
  });

  const submissions =
    questions.length === 0
      ? []
      : await prisma.questionSubmission.findMany({
          where: { userId, questionId: { in: questions.map((q) => q.id) } },
          select: {
            questionId: true,
            selectedAnswer: true,
            isCorrect: true,
            answeredAt: true,
          },
        });

  const answerByQuestion = new Map(
    submissions.map((submission) => [submission.questionId, submission]),
  );

  return {
    assignment: {
      id: assignment.id,
      courseId: assignment.course_id,
      status: assignment.status,
    },
    questions: questions.map((question) => {
      const answer = answerByQuestion.get(question.id);
      return {
        ...question,
        myAnswer: answer
          ? {
              selectedAnswer: answer.selectedAnswer,
              isCorrect: answer.isCorrect,
              answeredAt: answer.answeredAt,
            }
          : null,
      };
    }),
  };
}

export async function answerMyAssignmentQuestion(
  userId: string,
  id: string,
  questionId: string,
  input: AnswerSubmissionInput,
) {
  const assignment = await loadOwnAssignment(userId, id);

  if (assignment.status !== "IN_PROGRESS") {
    throw new AppError(
      409,
      "ASSIGNMENT_NOT_IN_PROGRESS",
      `Answers can only be submitted while the assignment is IN_PROGRESS (current status: ${assignment.status}).`,
    );
  }

  const submission = await prisma.courseSubmission.findUnique({
    where: { userId_courseId: { userId, courseId: assignment.course_id } },
    select: { review: { select: { id: true } } },
  });
  if (submission?.review) {
    throw new AppError(
      409,
      "ANSWERS_LOCKED",
      "This course submission has been reviewed, so its answers can no longer be changed.",
    );
  }

  const question = await prisma.courseQuestion.findFirst({
    where: { id: questionId, courseId: assignment.course_id, isActive: true },
    select: { id: true, choices: true, trueAnswer: true },
  });
  if (!question) {
    throw new AppError(
      404,
      "QUESTION_NOT_AVAILABLE",
      "The requested question is not available in this course.",
    );
  }

  if (!question.choices.includes(input.selectedAnswer)) {
    throw new AppError(
      400,
      "INVALID_ANSWER",
      "selectedAnswer must exactly match one of the question's choices.",
    );
  }

  const isCorrect = input.selectedAnswer === question.trueAnswer;
  const attemptNumber = input.attemptNumber ?? 1;
  const timeToAnswer = input.timeToAnswer;

  // Score formula: wrong = 0, correct ≤5s = 100, correct 5-45s = linear drop to 50
  let score: number | null = null;
  if (isCorrect && timeToAnswer !== undefined) {
    if (timeToAnswer <= 5) {
      score = 100;
    } else {
      score = Math.max(50, 100 - ((timeToAnswer - 5) / 40) * 50);
    }
  }

  const myAnswer = await prisma.questionSubmission.upsert({
    where: { userId_questionId: { userId, questionId } },
    create: {
      id: newId(),
      userId,
      questionId,
      selectedAnswer: input.selectedAnswer,
      isCorrect,
      attemptNumber,
      timeToAnswer,
      score,
    },
    update: {
      selectedAnswer: input.selectedAnswer,
      isCorrect,
      answeredAt: new Date(),
      attemptNumber,
      timeToAnswer,
      score,
    },
    select: { selectedAnswer: true, isCorrect: true, answeredAt: true },
  });

  return {
    myAnswer,
    progress: await detailedProgress(userId, assignment.course_id),
  };
}

export async function getMyDashboard(userId: string) {
  const assignments = await prisma.userCourseAssignment.findMany({
    where: { user_id: userId },
    select: {
      id: true,
      status: true,
      due_date: true,
      learning_path_course_id: true,
      learning_path_course_removed_at: true,
      userLearningPath: {
        select: { learningPath: { select: { id: true, name: true } } },
      },
    },
  });

  const dueSoonLimit = addDays(todayUtc(), 7);

  const summary = {
    total: assignments.length,
    notStarted: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    overdue: 0,
    dueSoon: 0,
  };

  type PathBucket = {
    learningPathId: string;
    name: string;
    totalCourses: number;
    notStarted: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    nextDueDate: string | null;
  };
  const buckets = new Map<string, PathBucket>();

  for (const assignment of assignments) {
    const dueDate = toDateOnly(assignment.due_date);
    const open = isOpenStatus(assignment.status);
    const overdue = open && isOverdue(assignment.due_date);
    const dueSoon = open && !overdue && dueDate <= dueSoonLimit;

    if (assignment.status === "NOT_STARTED") summary.notStarted += 1;
    else if (assignment.status === "IN_PROGRESS") summary.inProgress += 1;
    else if (assignment.status === "COMPLETED") summary.completed += 1;
    else summary.cancelled += 1;

    if (overdue) summary.overdue += 1;
    if (dueSoon) summary.dueSoon += 1;

    const hasActivePathLink =
      assignment.learning_path_course_id !== null &&
      assignment.learning_path_course_removed_at === null;
    const path = assignment.userLearningPath?.learningPath ?? null;
    if (!hasActivePathLink || !path) continue;

    const bucket = buckets.get(path.id) ?? {
      learningPathId: path.id,
      name: path.name,
      totalCourses: 0,
      notStarted: 0,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
      nextDueDate: null,
    };

    bucket.totalCourses += 1;
    if (assignment.status === "NOT_STARTED") bucket.notStarted += 1;
    else if (assignment.status === "IN_PROGRESS") bucket.inProgress += 1;
    else if (assignment.status === "COMPLETED") bucket.completed += 1;
    else bucket.cancelled += 1;

    if (open && (bucket.nextDueDate === null || dueDate < bucket.nextDueDate)) {
      bucket.nextDueDate = dueDate;
    }

    buckets.set(path.id, bucket);
  }

  return { summary, paths: [...buckets.values()] };
}
