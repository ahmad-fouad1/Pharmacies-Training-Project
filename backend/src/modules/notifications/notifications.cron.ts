import cron from "node-cron";
import { addDays, parseDateOnly, todayUtc, toDateOnly } from "../../lib/dates";
import { prisma } from "../../lib/prisma";
import {
  sendContactWebhook,
  sendPushNotification,
  sendPushNotificationToBranchManagers,
  toStudentNumber,
} from "./notifications.service";

export function startNotificationCronJobs() {
  // Run daily at 9:00 AM Cairo time.
  cron.schedule(
    "0 9 * * *",
    async () => {
      await sendDueSoonNotifications();
      await sendOverdueNotifications();
    },
    { timezone: "Africa/Cairo" },
  );
}

async function sendDueSoonNotifications() {
  const tomorrow = addDays(todayUtc(), 1);
  const tomorrowDate = parseDateOnly(tomorrow);

  const assignments = await prisma.userCourseAssignment.findMany({
    where: {
      due_date: tomorrowDate,
      hidden: false,
      status: { in: ["NOT_STARTED", "IN_PROGRESS"] },
      user: { status: "ACTIVE" },
      OR: [{ due_soon_notified_at: null }, { due_soon_webhook_sent_at: null }],
    },
    select: {
      id: true,
      user_id: true,
      status: true,
      due_date: true,
      video_ended_at: true,
      due_soon_notified_at: true,
      due_soon_webhook_sent_at: true,
      user: { select: { name: true, phone: true } },
      course: { select: { id: true, title: true } },
    },
  });

  for (const assignment of assignments) {
    const submission = await prisma.courseSubmission.findUnique({
      where: {
        userId_courseId: {
          userId: assignment.user_id,
          courseId: assignment.course.id,
        },
      },
      select: { attachments: { select: { type: true } } },
    });
    const imageUploaded = submission?.attachments.some((item) => item.type === "IMAGE") ?? false;
    const voiceUploaded = submission?.attachments.some((item) => item.type === "VOICE") ?? false;
    const message = deadlineReminderMessage({
      name: assignment.user.name,
      courseTitle: assignment.course.title,
      dueDate: toDateOnly(assignment.due_date),
      status: assignment.status,
      videoFinished: assignment.video_ended_at !== null,
      imageUploaded,
      voiceUploaded,
    });

    if (assignment.due_soon_notified_at === null) {
      try {
        await sendPushNotification(
          assignment.user_id,
          "تذكير لطيف من بوابة التدريب 👋",
          message,
        );
        await prisma.userCourseAssignment.update({
          where: { id: assignment.id },
          data: { due_soon_notified_at: new Date() },
        });
      } catch (error) {
        console.error(`Due-soon push notification failed for assignment ${assignment.id}:`, error);
      }
    }

    if (assignment.due_soon_webhook_sent_at === null) {
      try {
        const sent = await sendContactWebhook({
          type: "DEADLINE_REMINDER",
          studentNumber: toStudentNumber(assignment.user.phone),
          message,
          assignmentId: assignment.id,
          courseId: assignment.course.id,
          courseTitle: assignment.course.title,
          dueDate: toDateOnly(assignment.due_date),
          status: assignment.status,
          videoFinished: assignment.video_ended_at !== null,
          imageUploaded,
          voiceUploaded,
        });
        if (sent) {
          await prisma.userCourseAssignment.update({
            where: { id: assignment.id },
            data: { due_soon_webhook_sent_at: new Date() },
          });
        }
      } catch (error) {
        console.error(`Due-soon contact webhook failed for assignment ${assignment.id}:`, error);
      }
    }
  }
}

export function deadlineReminderMessage(input: {
  name: string;
  courseTitle: string;
  dueDate: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  videoFinished: boolean;
  imageUploaded: boolean;
  voiceUploaded: boolean;
}): string {
  const greeting = `أهلًا ${input.name} 👋`;
  const deadline = `باقي يوم واحد على موعد تسليم كورس «${input.courseTitle}» (${input.dueDate}).`;

  if (input.status === "NOT_STARTED") {
    return `${greeting}\n${deadline}\nلسه ما بدأتش الكورس، فابدأ اليوم عشان تلحق تكمّله في معاده. بالتوفيق 🌟`;
  }

  if (!input.videoFinished) {
    return `${greeting}\n${deadline}\nبدأت الكورس، وفاضلك تكمّل الفيديو للنهاية وترفع المطلوب. شدّ حيلك، أنت قريب تخلص 💪`;
  }

  if (!input.imageUploaded && !input.voiceUploaded) {
    return `${greeting}\nممتاز إنك خلّصت الفيديو 👏\n${deadline}\nفاضلك ترفع صورة وتسجيل صوتي، وبعدها تضغط على «إنهاء الكورس».`;
  }

  if (input.imageUploaded && !input.voiceUploaded) {
    return `${greeting}\nأنت قريب تخلص 👏\n${deadline}\nتم رفع الصورة، وفاضلك التسجيل الصوتي فقط.`;
  }

  if (!input.imageUploaded && input.voiceUploaded) {
    return `${greeting}\nأنت قريب تخلص 👏\n${deadline}\nتم رفع التسجيل الصوتي، وفاضلك الصورة فقط.`;
  }

  return `${greeting}\nممتاز، تم رفع الملفات المطلوبة لكورس «${input.courseTitle}» ✅\n${deadline}\nفاضلك تضغط على «إنهاء الكورس» عشان يكتمل رسميًا.`;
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
