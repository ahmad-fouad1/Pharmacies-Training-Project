import "./env-setup";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deadlineReminderMessage } from "../src/modules/notifications/notifications.cron";
import { toStudentNumber } from "../src/modules/notifications/notifications.service";

describe("friendly learner notifications", () => {
  it("converts an Egyptian local phone into the student number format", () => {
    assert.equal(toStudentNumber("01012345678"), "201012345678");
    assert.equal(toStudentNumber("201012345678"), "201012345678");
  });

  it("explains that a course has not started yet", () => {
    const message = deadlineReminderMessage({
      name: "سارة",
      courseTitle: "خدمة العملاء",
      dueDate: "2026-12-15",
      status: "NOT_STARTED",
      videoFinished: false,
      imageUploaded: false,
      voiceUploaded: false,
    });

    assert.match(message, /أهلًا سارة/);
    assert.match(message, /باقي يوم واحد/);
    assert.match(message, /لسه ما بدأتش الكورس/);
  });

  it("explains that the uploaded files only need the course to be finished", () => {
    const message = deadlineReminderMessage({
      name: "سارة",
      courseTitle: "خدمة العملاء",
      dueDate: "2026-12-15",
      status: "IN_PROGRESS",
      videoFinished: true,
      imageUploaded: true,
      voiceUploaded: true,
    });

    assert.match(message, /تم رفع الملفات المطلوبة/);
    assert.match(message, /إنهاء الكورس/);
  });
});
