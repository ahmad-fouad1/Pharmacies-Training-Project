import { UserRole } from "@prisma/client";

export type ApiRole = "ADMIN" | "STUDENT";

export function toApiRole(role: UserRole): ApiRole {
  return role === UserRole.ADMIN ? "ADMIN" : "STUDENT";
}

export function toPrismaRole(role: ApiRole): UserRole {
  return role === "ADMIN" ? UserRole.ADMIN : UserRole.STUDENT;
}
