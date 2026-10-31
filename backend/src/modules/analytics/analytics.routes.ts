import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  analyticsOverviewQuerySchema,
  type AnalyticsOverviewQuery,
} from "./analytics.schemas";
import { getAnalyticsOverview } from "./analytics.service";

export const analyticsRouter = Router();

const adminAndManager = sequence(authenticate, requireRole("ADMIN", "MANAGER"));

// GET /api/v1/analytics/overview?lowThreshold=&branchId= — leaderboard, attention
// lists and branch comparison in a single payload. A MANAGER's query branchId is
// ignored: the service pins every list to their own branch.
analyticsRouter.get(
  "/overview",
  adminAndManager,
  validate({ query: analyticsOverviewQuerySchema }),
  async (req, res) => {
    const overview = await getAnalyticsOverview(
      readValidated<AnalyticsOverviewQuery>(req, "query"),
      {
        branchId: req.user!.branchId,
        branchScoped: req.user!.role === "MANAGER",
      },
    );
    return res.status(200).json(overview);
  },
);
