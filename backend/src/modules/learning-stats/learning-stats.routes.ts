import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { getUserLearningStats } from "./learning-stats.service";

export const learningStatsRouter = Router();

learningStatsRouter.use(authenticate);

// GET /api/v1/me/stats — get current user's learning statistics
learningStatsRouter.get("/", async (req, res) => {
  const stats = await getUserLearningStats(req.user!.id);
  return res.status(200).json(stats);
});
