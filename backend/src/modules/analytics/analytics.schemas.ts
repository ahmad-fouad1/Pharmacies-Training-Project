import { z } from "zod";

export const LOW_THRESHOLD_DEFAULT = 50;

/** `lowThreshold` is the performance-rate percentage below which a completed
 * course is worth an admin's attention. `branchId` scopes every list except the
 * branch comparison to one branch; the id itself is checked against Branch. */
export const analyticsOverviewQuerySchema = z.object({
  lowThreshold: z.coerce.number().int().min(0).max(100).default(LOW_THRESHOLD_DEFAULT),
  branchId: z.string().trim().min(1).optional(),
});

export type AnalyticsOverviewQuery = z.infer<typeof analyticsOverviewQuerySchema>;
