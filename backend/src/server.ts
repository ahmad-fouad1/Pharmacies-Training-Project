import { app } from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { startNotificationCronJobs } from "./modules/notifications/notifications.cron";

startNotificationCronJobs();

const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}`);
});

const shutdown = async () => {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
};

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
