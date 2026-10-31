import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  answerSubmissionSchema,
  assignmentCreateSchema,
  assignmentFilterSchema,
  assignmentIdParamSchema,
  assignmentQuestionParamSchema,
  assignmentQuestionsQuerySchema,
  assignmentUpdateSchema,
  myAssignmentFilterSchema,
  type AnswerSubmissionInput,
  type AssignmentCreateInput,
  type AssignmentFilterQuery,
  type AssignmentIdParam,
  type AssignmentQuestionParam,
  type AssignmentQuestionsQuery,
  type AssignmentUpdateInput,
  type MyAssignmentFilterQuery,
} from "./assignment.schemas";
import {
  answerMyAssignmentQuestion,
  createAssignment,
  finishMyAssignment,
  getAssignmentById,
  getAssignmentSkippingPolicy,
  getMyAssignmentDetail,
  getMyDashboard,
  listAssignments,
  listMyAssignmentQuestions,
  listMyAssignments,
  markMyAssignmentVideoEnded,
  removeAssignment,
  startMyAssignment,
  updateAssignment,
} from "./assignment.service";

export const assignmentRouter = Router();

const adminOnly = sequence(authenticate, requireRole("ADMIN"));

// POST /api/v1/assignments — direct assignment; rejects courses that are
// actively owned by a learning path, naming the path in the error.
assignmentRouter.post(
  "/",
  adminOnly,
  validate({ body: assignmentCreateSchema }),
  async (req, res) => {
    const assignment = await createAssignment(
      readValidated<AssignmentCreateInput>(req, "body"),
    );
    return res.status(201).json({ assignment });
  },
);

// GET /api/v1/assignments?userId=&courseId=&status=&overdue=&page=&pageSize=
assignmentRouter.get(
  "/",
  adminOnly,
  validate({ query: assignmentFilterSchema }),
  async (req, res) => {
    const result = await listAssignments(
      readValidated<AssignmentFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/assignments/:id — includes per-checkpoint progress and the submission state.
assignmentRouter.get(
  "/:id",
  adminOnly,
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const assignment = await getAssignmentById(id);
    return res.status(200).json({ assignment });
  },
);

// PATCH /api/v1/assignments/:id — status transitions; schedule edits only while NOT_STARTED.
assignmentRouter.patch(
  "/:id",
  adminOnly,
  validate({ params: assignmentIdParamSchema, body: assignmentUpdateSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const assignment = await updateAssignment(
      id,
      readValidated<AssignmentUpdateInput>(req, "body"),
    );
    return res.status(200).json({ assignment });
  },
);

// DELETE /api/v1/assignments/:id — Remove: the assignment row and everything the
// learner produced for that course are deleted. PATCH { hidden: true } is the
// reversible alternative.
assignmentRouter.delete(
  "/:id",
  adminOnly,
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const removed = await removeAssignment(id);
    return res.status(200).json({ removed });
  },
);

// Student-facing endpoints live under their own router. The router-level guard
// is safe because /api/v1/me is owned by this module alone.
export const meRouter = Router();

meRouter.use(authenticate);

// GET /api/v1/me/assignments?status=&page=&pageSize=
meRouter.get(
  "/assignments",
  validate({ query: myAssignmentFilterSchema }),
  async (req, res) => {
    const result = await listMyAssignments(
      req.user!.id,
      readValidated<MyAssignmentFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/me/assignments/:id
meRouter.get(
  "/assignments/:id",
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const assignment = await getMyAssignmentDetail(req.user!.id, id);
    return res.status(200).json({ assignment });
  },
);

// POST /api/v1/me/assignments/:id/start — idempotent while IN_PROGRESS.
meRouter.post(
  "/assignments/:id/start",
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const assignment = await startMyAssignment(req.user!.id, id);
    return res.status(200).json({ assignment });
  },
);

// POST /api/v1/me/assignments/:id/video-ended — the player's end-of-video report.
meRouter.post(
  "/assignments/:id/video-ended",
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const result = await markMyAssignmentVideoEnded(req.user!.id, id);
    return res.status(200).json(result);
  },
);

// GET /api/v1/me/assignments/:id/skipping-policy — whether the student may seek in the video.
meRouter.get(
  "/assignments/:id/skipping-policy",
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const result = await getAssignmentSkippingPolicy(req.user!.id, id);
    return res.status(200).json(result);
  },
);

// POST /api/v1/me/assignments/:id/complete — the student asks to finish; the server
// applies the completion rules and only marks COMPLETED when all of them pass.
meRouter.post(
  "/assignments/:id/complete",
  validate({ params: assignmentIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const result = await finishMyAssignment(req.user!.id, id);
    return res.status(200).json(result);
  },
);

// GET /api/v1/me/assignments/:id/questions?checkpoint=
meRouter.get(
  "/assignments/:id/questions",
  validate({ params: assignmentIdParamSchema, query: assignmentQuestionsQuerySchema }),
  async (req, res) => {
    const { id } = readValidated<AssignmentIdParam>(req, "params");
    const result = await listMyAssignmentQuestions(
      req.user!.id,
      id,
      readValidated<AssignmentQuestionsQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// POST /api/v1/me/assignments/:id/questions/:questionId/answer — upserts the
// attempt and regrades it until the course submission is reviewed.
meRouter.post(
  "/assignments/:id/questions/:questionId/answer",
  validate({ params: assignmentQuestionParamSchema, body: answerSubmissionSchema }),
  async (req, res) => {
    const { id, questionId } = readValidated<AssignmentQuestionParam>(req, "params");
    const result = await answerMyAssignmentQuestion(
      req.user!.id,
      id,
      questionId,
      readValidated<AnswerSubmissionInput>(req, "body"),
    );
    return res.status(200).json(result);
  },
);

// GET /api/v1/me/dashboard
meRouter.get("/dashboard", async (req, res) => {
  const dashboard = await getMyDashboard(req.user!.id);
  return res.status(200).json(dashboard);
});
