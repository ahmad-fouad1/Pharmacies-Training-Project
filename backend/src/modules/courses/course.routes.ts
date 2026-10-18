import { Router } from "express";
import type { IdParam } from "../../lib/ids";
import { idParamSchema } from "../../lib/ids";
import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  courseAssignBySchema,
  type CourseAssignByInput,
} from "../assignments/assignment.schemas";
import { assignCourseByFilters } from "../assignments/assignment.service";
import {
  studentFilterSchema,
  type StudentFilterQuery,
} from "../students/student.schemas";
import {
  courseCreateSchema,
  courseFilterSchema,
  courseUpdateSchema,
  type CourseCreateInput,
  type CourseFilterQuery,
  type CourseUpdateInput,
} from "./course.schemas";
import {
  createCourse,
  deleteCourse,
  getCourseById,
  getCourseAssignedUserIds,
  listCourseNotAssignedUsers,
  listCourses,
  updateCourse,
} from "./course.service";

export const courseRouter = Router();

// Guards are attached per route instead of with `courseRouter.use(...)`:
// questionRouter shares this prefix, and a router-level guard would also run
// for /:courseId/questions requests this router never matches, forcing a second
// token verification and user lookup per request.
const adminOnly = sequence(authenticate, requireRole("ADMIN"));

// POST /api/v1/courses
courseRouter.post(
  "/",
  adminOnly,
  validate({ body: courseCreateSchema }),
  async (req, res) => {
    const course = await createCourse(readValidated<CourseCreateInput>(req, "body"));
    return res.status(201).json({ course });
  },
);

// GET /api/v1/courses?status=&search=&page=&pageSize=
courseRouter.get(
  "/",
  adminOnly,
  validate({ query: courseFilterSchema }),
  async (req, res) => {
    const result = await listCourses(readValidated<CourseFilterQuery>(req, "query"));
    return res.status(200).json(result);
  },
);

// GET /api/v1/courses/:id
courseRouter.get(
  "/:id",
  adminOnly,
  validate({ params: idParamSchema }),
  async (req, res) => {
    const { id } = readValidated<IdParam>(req, "params");
    return res.status(200).json({ course: await getCourseById(id) });
  },
);

// GET /api/v1/courses/:id/assigned-users — returns user IDs already assigned to this course
courseRouter.get(
  "/:id/assigned-users",
  adminOnly,
  validate({ params: idParamSchema }),
  async (req, res) => {
    const { id } = readValidated<IdParam>(req, "params");
    const userIds = await getCourseAssignedUserIds(id);
    return res.status(200).json({ userIds });
  },
);

// GET /api/v1/courses/:id/not-assigned-users — students still assignable to this course.
courseRouter.get(
  "/:id/not-assigned-users",
  adminOnly,
  validate({ params: idParamSchema, query: studentFilterSchema }),
  async (req, res) => {
    const { id } = readValidated<IdParam>(req, "params");
    const result = await listCourseNotAssignedUsers(
      id,
      readValidated<StudentFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// PATCH /api/v1/courses/:id
courseRouter.patch(
  "/:id",
  adminOnly,
  validate({ params: idParamSchema, body: courseUpdateSchema }),
  async (req, res) => {
    const { id } = readValidated<IdParam>(req, "params");
    const course = await updateCourse(id, readValidated<CourseUpdateInput>(req, "body"));
    return res.status(200).json({ course });
  },
);

// DELETE /api/v1/courses/:id — only unused DRAFT courses can be hard-deleted.
courseRouter.delete(
  "/:id",
  adminOnly,
  validate({ params: idParamSchema }),
  async (req, res) => {
    const { id } = readValidated<IdParam>(req, "params");
    await deleteCourse(id);
    return res.status(204).send();
  },
);

// POST /api/v1/courses/assignby — bulk-assign one course by profile filters
// (gender, jobNames, branchNames; AND across types, OR within lists).
courseRouter.post(
  "/assignby",
  adminOnly,
  validate({ body: courseAssignBySchema }),
  async (req, res) => {
    const result = await assignCourseByFilters(
      readValidated<CourseAssignByInput>(req, "body"),
    );
    return res.status(200).json(result);
  },
);
