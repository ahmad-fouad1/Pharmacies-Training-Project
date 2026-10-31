import { UserRole } from "@prisma/client";

export type ApiRole = "ADMIN" | "STUDENT" | "MANAGER";

export function toApiRole(role: UserRole): ApiRole {
  return role === UserRole.ADMIN ? "ADMIN" : role === UserRole.MANAGER ? "MANAGER" : "STUDENT";
}

export function toPrismaRole(role: ApiRole): UserRole {
  return role === "ADMIN" ? UserRole.ADMIN : role === "MANAGER" ? UserRole.MANAGER : UserRole.STUDENT;
}

/** Roles that are assigned courses and tracked by learning statistics. */
export const LEARNER_PRISMA_ROLES: readonly UserRole[] = [
  UserRole.STUDENT,
  UserRole.MANAGER,
];

export function isLearnerRole(role: ApiRole): boolean {
  return role === "STUDENT" || role === "MANAGER";
}
