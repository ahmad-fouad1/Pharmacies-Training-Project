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
