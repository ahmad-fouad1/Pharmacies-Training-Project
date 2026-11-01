import { z } from "zod";

import { paginationQuerySchema } from "../../lib/pagination";

export const ACCOUNT_REQUEST_STATUSES = [
  "EMAIL_UNVERIFIED",
  "PENDING_APPROVAL",
  "REJECTED",
  "INVITATION_SENT",
  "COMPLETED",
] as const;

const idSegment = z.string().trim().min(1).max(64);

export const accountRequestFilterSchema = paginationQuerySchema.extend({
  status: z.enum(ACCOUNT_REQUEST_STATUSES).optional(),
});
export type AccountRequestFilterQuery = z.infer<typeof accountRequestFilterSchema>;

export const accountRequestIdParamSchema = z.object({ id: idSegment });
export type AccountRequestIdParam = z.infer<typeof accountRequestIdParamSchema>;

/**
 * Optional confirm body for approval: the subset of auto-assign preview paths
 * the admin kept. Absent body = assign every matching path, as before the
 * preview existed.
 */
export const approveAccountRequestSchema = z
  .object({
    pathIds: z.array(idSegment).max(50).optional(),
  })
  .optional();
export type ApproveAccountRequestInput = z.infer<typeof approveAccountRequestSchema>;
