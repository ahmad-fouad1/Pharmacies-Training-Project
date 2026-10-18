import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  studentFilterSchema,
  type StudentFilterQuery,
} from "../students/student.schemas";
import {
  assignBySchema,
  assignPathSchema,
  pathCreateSchema,
  pathFilterSchema,
  pathIdParamSchema,
  pathUpdateSchema,
  setPathCoursesSchema,
  type AssignByInput,
  type AssignPathInput,
  type PathCreateInput,
  type PathFilterQuery,
  type PathIdParam,
  type PathUpdateInput,
  type SetPathCoursesInput,
} from "./path.schemas";
import {
  assignPathByFilters,
  assignPathToStudents,
  createPath,
  deletePath,
  getPathAssignedUserIds,
  getPathById,
  listPathNotAssignedUsers,
  listPaths,
  setPathCourses,
  updatePath,
} from "./path.service";

export const pathRouter = Router();

const adminOnly = sequence(authenticate, requireRole("ADMIN"));

// POST /api/v1/learning-paths
pathRouter.post(
  "/",
  adminOnly,
  validate({ body: pathCreateSchema }),
  async (req, res) => {
    const result = await createPath(readValidated<PathCreateInput>(req, "body"));
    return res.status(201).json(result);
  },
);

// GET /api/v1/learning-paths?search=&page=&pageSize=
pathRouter.get(
  "/",
  adminOnly,
  validate({ query: pathFilterSchema }),
  async (req, res) => {
    const result = await listPaths(readValidated<PathFilterQuery>(req, "query"));
    return res.status(200).json(result);
  },
);

// GET /api/v1/learning-paths/:id
pathRouter.get(
  "/:id",
  adminOnly,
  validate({ params: pathIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const result = await getPathById(id);
    return res.status(200).json(result);
  },
);

// GET /api/v1/learning-paths/:id/assigned-users — returns user IDs already assigned to this path
pathRouter.get(
  "/:id/assigned-users",
  adminOnly,
  validate({ params: pathIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const userIds = await getPathAssignedUserIds(id);
    return res.status(200).json({ userIds });
  },
);

// GET /api/v1/learning-paths/:id/not-assigned-users — students still assignable to this path.
pathRouter.get(
  "/:id/not-assigned-users",
  adminOnly,
  validate({ params: pathIdParamSchema, query: studentFilterSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const result = await listPathNotAssignedUsers(
      id,
      readValidated<StudentFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// PATCH /api/v1/learning-paths/:id
pathRouter.patch(
  "/:id",
  adminOnly,
  validate({ params: pathIdParamSchema, body: pathUpdateSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const learningPath = await updatePath(
      id,
      readValidated<PathUpdateInput>(req, "body"),
    );
    return res.status(200).json({ learningPath });
  },
);

// DELETE /api/v1/learning-paths/:id
pathRouter.delete(
  "/:id",
  adminOnly,
  validate({ params: pathIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    await deletePath(id);
    return res.status(204).send();
  },
);

// PUT /api/v1/learning-paths/:id/courses — atomic reorder with cancellation stamping.
pathRouter.put(
  "/:id/courses",
  adminOnly,
  validate({ params: pathIdParamSchema, body: setPathCoursesSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const result = await setPathCourses(
      id,
      readValidated<SetPathCoursesInput>(req, "body"),
    );
    return res.status(200).json(result);
  },
);

// POST /api/v1/learning-paths/assignby — bulk-assign by profile filters
// (gender, jobNames, branchNames; AND across types, OR within lists).
pathRouter.post(
  "/assignby",
  adminOnly,
  validate({ body: assignBySchema }),
  async (req, res) => {
    const result = await assignPathByFilters(
      readValidated<AssignByInput>(req, "body"),
    );
    return res.status(200).json(result);
  },
);

// POST /api/v1/learning-paths/:id/assign
pathRouter.post(
  "/:id/assign",
  adminOnly,
  validate({ params: pathIdParamSchema, body: assignPathSchema }),
  async (req, res) => {
    const { id } = readValidated<PathIdParam>(req, "params");
    const { userIds, startDate } = readValidated<AssignPathInput>(req, "body");
    const result = await assignPathToStudents(id, userIds, startDate);
    return res.status(200).json(result);
  },
);
