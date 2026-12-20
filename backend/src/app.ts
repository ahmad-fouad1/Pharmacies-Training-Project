import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { env } from "./config/env";
import { notFound, errorHandler } from "./middleware/error";
import { assignmentRouter, meRouter } from "./modules/assignments/assignment.routes";
import { analyticsRouter } from "./modules/analytics/analytics.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { accountRequestRouter } from "./modules/account-requests/account-request.routes";
import { courseRouter } from "./modules/courses/course.routes";
import { questionRouter } from "./modules/courses/question.routes";
import { pathRouter } from "./modules/learning-paths/path.routes";
import { referenceRouter } from "./modules/reference-data/reference.routes";
import {
  meSubmissionRouter,
  submissionRouter,
} from "./modules/submissions/submission.routes";
import { learningStatsRouter } from "./modules/learning-stats/learning-stats.routes";
import { studentRouter } from "./modules/students/student.routes";
import { userRouter } from "./modules/users/user.routes";
import { notificationsRouter } from "./modules/notifications/notifications.routes";
import { startNotificationCronJobs } from "./modules/notifications/notifications.cron";

export const app = express();

app.disable("x-powered-by");
// nginx is the only hop in front of the API, so the real client IP lives in the
// last (i.e. first-from-right) X-Forwarded-For entry. Without this every student
// behind that proxy shares one rate-limit bucket.
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN.split(",").map((value) => value.trim()),
    credentials: true,
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
      },
    },
  }),
);

app.get("/health", (_req, res) =>
  res.status(200).json({
    status: "ok",
    service: "company-training-backend",
    timestamp: new Date().toISOString(),
  }),
);

// Account creation and authentication are public; learning content management
// is administrator-only and mounted behind the role guard inside each router.
app.use("/api/v1/users", userRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/courses", courseRouter);
app.use("/api/v1/courses", questionRouter);
app.use("/api/v1/learning-paths", pathRouter);
app.use("/api/v1/assignments", assignmentRouter);
app.use("/api/v1/me", meRouter);
app.use("/api/v1/submissions", submissionRouter);
app.use("/api/v1/me", meSubmissionRouter);
app.use("/api/v1/me/stats", learningStatsRouter);
app.use("/api/v1/students", studentRouter);
app.use("/api/v1/account-requests", accountRequestRouter);
app.use("/api/v1/reference-data", referenceRouter);
app.use("/api/v1/analytics", analyticsRouter);
app.use("/api/v1/notifications", notificationsRouter);

app.use(notFound);
app.use(errorHandler);

startNotificationCronJobs();
