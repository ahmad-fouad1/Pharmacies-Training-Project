import cron from "node-cron";
import { addDays, parseDateOnly, todayUtc } from "../../lib/dates";
import { prisma } from "../../lib/prisma";
import { sendPushNotification, sendPushNotificationToBranchManagers } from "./notifications.service";

export function startNotificationCronJobs() {
  // Run daily at 9:00 AM
  cron.schedule("0 9 * * *", async () => {
    await sendDueSoonNotifications();
    await sendOverdueNotifications();
  });
}

async function sendDueSoonNotifications() {
  const tomorrow = addDays(todayUtc(), 1);
  const tomorrowDate = parseDateOnly(tomorrow);

  const assignments = await prisma.userCourseAssignment.findMany({
    where: {
      due_date: tomorrowDate,
      hidden: false,
      user: { status: "ACTIVE" },
      due_soon_notified_at: null,
    },
    select: {
      id: true,
      user_id: true,
      course: { select: { title: true } },
    },
  });

  for (const assignment of assignments) {
    await sendPushNotification(
      assignment.user_id,
      "تذكير: كورس هيسلم بكرة",
      `لا تنسى تسلّم كورس ${assignment.course.title}، آخر موعد هو بكره.`,
    );

    await prisma.userCourseAssignment.update({
      where: { id: assignment.id },
      data: { due_soon_notified_at: new Date() },
    });
  }
}

async function sendOverdueNotifications() {
  const today = todayUtc();
  const todayDate = parseDateOnly(today);

  const assignments = await prisma.userCourseAssignment.findMany({
    where: {
      due_date: { lt: todayDate },
      hidden: false,
      status: { in: ["NOT_STARTED", "IN_PROGRESS"] },
      overdue_notified_at: null,
      user: { status: "ACTIVE" },
    },
    select: {
      id: true,
      user_id: true,
      user: { select: { branchId: true, name: true } },
      course: { select: { title: true } },
    },
  });

  for (const assignment of assignments) {
    if (!assignment.user.branchId) continue;

    await sendPushNotificationToBranchManagers(
      assignment.user.branchId,
      "كورس متأخر",
      `${assignment.user.name} لم يسلم كورس ${assignment.course.title} بعد، وهو متأخر عنه.`,
    );

    await prisma.userCourseAssignment.update({
      where: { id: assignment.id },
      data: { overdue_notified_at: new Date() },
    });
  }
}
