import webpush from "web-push";
import { prisma } from "../../lib/prisma";
import { env } from "../../config/env";

export type ContactWebhookPayload = {
  studentNumber: string;
  message: string;
  type: "DEADLINE_REMINDER" | "LEARNING_PATH_ASSIGNED" | "COURSE_ASSIGNED";
  [key: string]: unknown;
};

webpush.setVapidDetails(
  env.VAPID_SUBJECT,
  env.VAPID_PUBLIC_KEY,
  env.VAPID_PRIVATE_KEY,
);

export function getVapidPublicKey(): string {
  return env.VAPID_PUBLIC_KEY;
}

/** Convert the app's Egyptian local phone format (01XXXXXXXXX) to 20XXXXXXXXXX. */
export function toStudentNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("20")) return digits;
  if (digits.startsWith("0")) return `20${digits.slice(1)}`;
  return digits;
}

/** Send a contact message to n8n. Returns false when the integration is not configured. */
export async function sendContactWebhook(payload: ContactWebhookPayload): Promise<boolean> {
  const url = env.N8N_CONTACT_WEBHOOK_URL;
  if (!url) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const responseBody = await response.text().catch(() => "");
      throw new Error(
        `n8n contact webhook returned ${response.status}${responseBody ? `: ${responseBody.slice(0, 200)}` : ""}.`,
      );
    }

    return true;
  } finally {
    clearTimeout(timeout);
  }
}

export async function registerSubscription(
  userId: string,
  subscription: webpush.PushSubscription,
): Promise<void> {
  await prisma.userPushSubscription.upsert({
    where: {
      userId_endpoint: {
        userId,
        endpoint: subscription.endpoint,
      },
    },
    update: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    create: {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  });
}

export async function unregisterSubscription(
  userId: string,
  endpoint: string,
): Promise<void> {
  await prisma.userPushSubscription.deleteMany({
    where: { userId, endpoint },
  });
}

export async function sendPushNotification(
  userId: string,
  title: string,
  body: string,
): Promise<void> {
  const subscriptions = await prisma.userPushSubscription.findMany({
    where: { userId },
  });

  if (subscriptions.length === 0) {
    return;
  }

  const payload = JSON.stringify({ title, body });

  const results = await Promise.allSettled(
    subscriptions.map((sub) =>
      webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        payload,
      ),
    ),
  );

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      const error = result.reason;
      if (error.statusCode === 410 || error.statusCode === 404) {
        prisma.userPushSubscription
          .delete({ where: { id: subscriptions[index].id } })
          .catch(() => {});
      }
    }
  });
}

export async function sendPushNotificationToBranchManagers(
  branchId: string,
  title: string,
  body: string,
): Promise<void> {
  const managers = await prisma.user.findMany({
    where: { branchId, role: "MANAGER" },
    select: { id: true },
  });

  await Promise.all(managers.map((m) => sendPushNotification(m.id, title, body)));
}
