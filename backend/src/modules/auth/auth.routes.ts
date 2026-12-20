import { Router } from "express";
import rateLimit from "express-rate-limit";

import { authenticate } from "../../middleware/auth";
import {
  forgotPassword,
  login,
  resetPassword,
} from "./auth.service";

export const authRouter = Router();

const rateLimitMessage = {
  error: {
    code: "RATE_LIMITED",
    message: "Too many requests. Please wait a moment and try again.",
  },
};

// Tighter than the global limiter to slow credential stuffing on the one
// endpoint where guessing pays off; password recovery endpoints get their own
// dedicated caps below.
const loginRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

const forgotPasswordRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

const resetPasswordRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

// POST /api/v1/auth/login
// Accepts { phone, password } for newly registered accounts, or
// { email, password } for existing accounts with an email address.
authRouter.post("/login", loginRateLimit, async (req, res) => {
  const result = await login(req.body);
  return res.status(200).json(result);
});

// GET /api/v1/auth/me
// Returns the currently authenticated and active user loaded by `authenticate`.
authRouter.get("/me", authenticate, (req, res) => {
  return res.status(200).json({ user: req.user! });
});

// POST /api/v1/auth/forgot-password
// Body: { email }
authRouter.post("/forgot-password", forgotPasswordRateLimit, async (req, res) => {
  const result = await forgotPassword(req.body);
  return res.status(200).json(result);
});

// POST /api/v1/auth/reset-password
// Body: { token, password, confirmPassword }
authRouter.post("/reset-password", resetPasswordRateLimit, async (req, res) => {
  const result = await resetPassword(req.body);
  return res.status(200).json(result);
});
