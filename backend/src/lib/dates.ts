import { z } from "zod";

import { AppError } from "../middleware/error";

const DAY_MS = 86_400_000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Zod keeps the wire format; conversion to Date happens here so invalid calendar days are rejected. */
export const dateOnlySchema = z
  .string()
  .trim()
  .regex(DATE_ONLY_PATTERN, "Use the YYYY-MM-DD date format.");

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** `start_date`, `due_date` and `assigned_at` are `@db.Date` columns, so only the UTC calendar day is meaningful. */
export function toDateOnly(value: Date): string {
  return formatDate(value);
}

export function todayUtc(): string {
  return formatDate(new Date());
}

export function parseDateOnly(value: string): Date {
  if (DATE_ONLY_PATTERN.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || formatDate(date) !== value) {
      throw new AppError(400, "VALIDATION_ERROR", `"${value}" is not a real calendar date.`);
    }
    return date;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, "VALIDATION_ERROR", `"${value}" is not a valid date.`);
  }
  return parsed;
}

export function addDays(dateOnly: string, days: number): string {
  const base = parseDateOnly(dateOnly);
  return formatDate(new Date(base.getTime() + days * DAY_MS));
}

export function dayDifference(from: string, to: string): number {
  return Math.round((parseDateOnly(to).getTime() - parseDateOnly(from).getTime()) / DAY_MS);
}

/** A task is overdue once its UTC calendar day has fully passed. */
export function isOverdue(dueDate: Date | null, now: Date = new Date()): boolean {
  if (!dueDate) return false;
  return now.getTime() >= dueDate.getTime() + DAY_MS;
}
