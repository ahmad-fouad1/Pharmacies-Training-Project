import { Router, type Request } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  promoteStudentSchema,
  studentFilterSchema,
  studentIdParamSchema,
  studentRoleSchema,
  updateEmailSchema,
  adminResetPasswordSchema,
  type PromoteStudentInput,
  type StudentFilterQuery,
  type StudentIdParam,
  type StudentRoleInput,
  type UpdateEmailInput,
  type AdminResetPasswordInput,
} from "./student.schemas";
import {
  getStudentById,
  listStudents,
  activateStudent,
  inactivateStudent,
  promoteStudent,
  deleteStudent,
  setStudentRole,
  updateStudentEmail,
  adminResetPassword,
} from "./student.service";

export const studentRouter = Router();

const adminOnly = sequence(authenticate, requireRole("ADMIN"));
// A MANAGER reads the roster but only for their own branch, which the service
// forces; every write below stays administrator-only.
const adminAndManager = sequence(authenticate, requireRole("ADMIN", "MANAGER"));

/** The viewer identity `authenticate` resolved; `requireRole` guarantees it. */
function viewer(req: Request) {
  return { role: req.user!.role, branchId: req.user!.branchId };
}

// GET /api/v1/students?search=&branchId=&jobId=&gender=&status=&page=&pageSize=
studentRouter.get(
  "/",
  adminAndManager,
  validate({ query: studentFilterSchema }),
  async (req, res) => {
    const result = await listStudents(
      readValidated<StudentFilterQuery>(req, "query"),
      viewer(req),
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/students/:id — profile plus learning paths and stats.
studentRouter.get(
  "/:id",
  adminAndManager,
  validate({ params: studentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const student = await getStudentById(id, viewer(req));
    return res.status(200).json({ student });
  },
);

// POST /api/v1/students/:id — promote to an ACTIVE admin with the given email.
studentRouter.post(
  "/:id",
  adminOnly,
  validate({ params: studentIdParamSchema, body: promoteStudentSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const input = readValidated<PromoteStudentInput>(req, "body");
    const user = await promoteStudent(id, input);
    return res.status(200).json({ user });
  },
);

// PATCH /api/v1/students/:id/role — switch a learner between STUDENT and MANAGER.
studentRouter.patch(
  "/:id/role",
  adminOnly,
  validate({ params: studentIdParamSchema, body: studentRoleSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const { role } = readValidated<StudentRoleInput>(req, "body");
    const user = await setStudentRole(id, role);
    return res.status(200).json({ user });
  },
);

// PATCH /api/v1/students/:id/activate — approve a pending or suspended account.
studentRouter.patch(
  "/:id/activate",
  adminOnly,
  validate({ params: studentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const student = await activateStudent(id);
    return res.status(200).json({ student });
  },
);

// PATCH /api/v1/students/:id/inactivate — block a learner from signing in
// without deleting their account or training history.
studentRouter.patch(
  "/:id/inactivate",
  adminOnly,
  validate({ params: studentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const student = await inactivateStudent(id);
    return res.status(200).json({ student });
  },
);

// DELETE /api/v1/students/:id — remove a student with no training history.
studentRouter.delete(
  "/:id",
  adminOnly,
  validate({ params: studentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    await deleteStudent(id);
    return res.status(204).send();
  },
);

// PATCH /api/v1/students/:id/email — update student email address
studentRouter.patch(
  "/:id/email",
  adminOnly,
  validate({ params: studentIdParamSchema, body: updateEmailSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const { email } = readValidated<UpdateEmailInput>(req, "body");
    const result = await updateStudentEmail(id, email);
    return res.status(200).json(result);
  },
);

// POST /api/v1/students/:id/reset-password — admin password reset (no token required)
studentRouter.post(
  "/:id/reset-password",
  adminOnly,
  validate({ params: studentIdParamSchema, body: adminResetPasswordSchema }),
  async (req, res) => {
    const { id } = readValidated<StudentIdParam>(req, "params");
    const { password } = readValidated<AdminResetPasswordInput>(req, "body");
    const result = await adminResetPassword(id, password);
    return res.status(200).json(result);
  },
);
