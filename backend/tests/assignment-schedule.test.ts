import "./env-setup";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addDays, todayUtc } from "../src/lib/dates";
import { AppError } from "../src/middleware/error";
import { scheduleFromInput } from "../src/modules/assignments/assignment.service";

describe("scheduleFromInput", () => {
  it("defaults startDate to todayUtc and calculates dueDate from default duration", () => {
    const today = todayUtc();
    const schedule = scheduleFromInput(undefined, undefined, undefined, 5, {
      rejectPastStartDate: true,
    });

    assert.equal(schedule.startDate, today);
    assert.equal(schedule.durationDays, 5);
    assert.equal(schedule.dueDate, addDays(today, 4));
  });

  it("uses a provided future startDate and calculates dueDate from duration", () => {
    const futureStart = addDays(todayUtc(), 10);
    const schedule = scheduleFromInput(futureStart, undefined, undefined, 7, {
      rejectPastStartDate: true,
    });

    assert.equal(schedule.startDate, futureStart);
    assert.equal(schedule.durationDays, 7);
    assert.equal(schedule.dueDate, addDays(futureStart, 6));
  });

  it("rejects a past startDate when rejectPastStartDate is enabled", () => {
    const yesterday = addDays(todayUtc(), -1);

    assert.throws(
      () =>
        scheduleFromInput(yesterday, undefined, undefined, 5, {
          rejectPastStartDate: true,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 400);
        assert.equal(error.code, "VALIDATION_ERROR");
        return true;
      },
    );
  });
});
