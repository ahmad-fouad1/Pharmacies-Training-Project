import { z } from "zod";

import { normalizeEmail } from "../../lib/identifiers";
import { paginationQuerySchema } from "../../lib/pagination";
import { normalizePasswordForStorage } from "../../lib/password";

export const STUDENT_GENDERS = ["MALE", "FEMALE"] as const;
export const STUDENT_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;

const idSegment = z.string().trim().min(1).max(64);

// Piped, not chained off z.email(): format checks run in declaration order, so a trailing .trim() would validate the untrimmed value.
const emailField = z
  .string()
  .transform((val) => normalizeEmail(val))
  .pipe(z.email().max(254));

export const studentFilterSchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
  branchId: idSegment.optional(),
  jobId: idSegment.optional(),
  gender: z.enum(STUDENT_GENDERS).optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  role: z.enum(["ADMIN"]).optional(),
});
export type StudentFilterQuery = z.infer<typeof studentFilterSchema>;

export const studentIdParamSchema = z.object({ id: idSegment });
export type StudentIdParam = z.infer<typeof studentIdParamSchema>;

export const promoteStudentSchema = z.object({ email: emailField });
export type PromoteStudentInput = z.infer<typeof promoteStudentSchema>;

// Administrators are not handled here: they are appointed by promoteStudentSchema
// and this schema cannot demote one by accident.
export const studentRoleSchema = z.object({
  role: z.enum(["STUDENT", "MANAGER"]),
});
export type StudentRoleInput = z.infer<typeof studentRoleSchema>;

export const updateEmailSchema = z.object({ email: emailField });
export type UpdateEmailInput = z.infer<typeof updateEmailSchema>;

export const adminResetPasswordSchema = z.object({
  password: z
    .string()
    .transform((val) => normalizePasswordForStorage(val))
    .pipe(z.string().min(8).max(128)),
});
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;
