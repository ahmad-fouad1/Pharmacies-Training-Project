import { Router } from "express";
import rateLimit from "express-rate-limit";

import { authenticate } from "../../middleware/auth";
import {
  forgotPassword,
  getCurrentUser,
  login,
  resetPassword,
} from "./auth.service";

export const authRouter = Router();

// Tighter than the global limiter to slow credential stuffing on the one
// endpoint where guessing pays off; other auth routes keep the global limit.
const loginRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

// POST /api/v1/auth/login
// Accepts { phone, password } for newly registered accounts, or
// { email, password } for existing accounts with an email address.
authRouter.post("/login", loginRateLimit, async (req, res) => {
  const result = await login(req.body);
  return res.status(200).json(result);
});

// GET /api/v1/auth/me
// Returns the currently authenticated and active user.
authRouter.get("/me", authenticate, async (req, res) => {
  const user = await getCurrentUser(req.user!.id);
  return res.status(200).json({ user });
});

// POST /api/v1/auth/forgot-password
// Body: { email }
authRouter.post("/forgot-password", async (req, res) => {
  const result = await forgotPassword(req.body);
  return res.status(200).json(result);
});

// POST /api/v1/auth/reset-password
// Body: { token, password, confirmPassword }
authRouter.post("/reset-password", async (req, res) => {
  const result = await resetPassword(req.body);
  return res.status(200).json(result);
});
