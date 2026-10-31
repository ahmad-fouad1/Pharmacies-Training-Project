import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import { userIdParamSchema, type UserIdParam } from "./user.schemas";
import { createUser, getUserProfile } from "./user.service";

export const userRouter = Router();

// POST /api/v1/users — public student signup; files an account request.
userRouter.post("/", async (req, res) => {
  const result = await createUser(req.body);

  return res.status(201).json({
    message:
      "Account request filed successfully. An administrator will review it and activate your account.",
    request: result.request,
    notification: result.notification,
  });
});

// GET /api/v1/users/:id/profile — another learner's statistics page. A MANAGER is
// pinned to their own branch; an id outside it answers as not found.
userRouter.get(
  "/:id/profile",
  sequence(authenticate, requireRole("ADMIN", "MANAGER")),
  validate({ params: userIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<UserIdParam>(req, "params");
    const profile = await getUserProfile(id, {
      role: req.user!.role,
      branchId: req.user!.branchId,
    });
    return res.status(200).json(profile);
  },
);
