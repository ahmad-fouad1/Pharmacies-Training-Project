import { Router } from "express";
import { createUser } from "./user.service";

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
