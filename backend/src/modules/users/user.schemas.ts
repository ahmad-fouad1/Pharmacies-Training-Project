import { z } from "zod";

const idSegment = z.string().trim().min(1).max(64);

export const userIdParamSchema = z.object({ id: idSegment });
export type UserIdParam = z.infer<typeof userIdParamSchema>;
