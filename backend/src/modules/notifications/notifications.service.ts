import webpush from "web-push";
import { prisma } from "../../lib/prisma";
import { env } from "../../config/env";

webpush.setVapidDetails(
  env.VAPID_SUBJECT,
  env.VAPID_PUBLIC_KEY,
  env.VAPID_PRIVATE_KEY,
);

export function getVapidPublicKey(): string {
  return env.VAPID_PUBLIC_KEY;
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
