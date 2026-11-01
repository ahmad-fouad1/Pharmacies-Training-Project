#!/usr/bin/env node
/**
 * TEMPORARY local test harness for the push-notification feature — delete with:
 *   rm backend/scripts/test-notification.mjs
 *
 * Plain .mjs on purpose: the Docker runtime image ships `dist/` and node_modules
 * but no `tsx`, so a TypeScript script could only run in the builder image.
 *
 * It imports the compiled modules the API actually ships (`lib/prisma` and
 * `notifications.service`), so a successful run proves the real code path works
 * with the real VAPID keys and the real subscription rows.
 *
 * Against the Docker stack (the database is not published to the host):
 *   docker compose -f deploy/docker-compose.prod.yml cp \
 *     backend/scripts/test-notification.mjs api:/app/test-notification.mjs
 *   docker compose -f deploy/docker-compose.prod.yml exec api \
 *     node /app/test-notification.mjs list
 *   docker compose -f deploy/docker-compose.prod.yml exec api \
 *     node /app/test-notification.mjs send --to ahmed --scenario assigned
 *
 * Locally, after `npm run build` and with backend/.env pointing at a live database:
 *   node scripts/test-notification.mjs list
 *
 * Usage:
 *   node test-notification.mjs list
 *   node test-notification.mjs send --to <id|phone|name-part|all> [options]
 *
 * send options:
 *   --scenario <ping|assigned|redo|due-soon|overdue>   default: ping
 *   --course <title>        default: the target's newest assigned course
 *   --due <YYYY-MM-DD>      default: that assignment's due date, else tomorrow
 *   --mode <service|raw>    default: service (the shipping function);
 *                           raw sends per subscription and prints each HTTP status
 *   --dry-run               print the payload and recipients, send nothing
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCENARIOS = ["ping", "assigned", "redo", "due-soon", "overdue"];

/** The script sits in backend/scripts/ in the repo, but beside dist/ inside the image. */
function findDist() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const base of [here, path.dirname(here)]) {
    const dist = path.join(base, "dist", "src");
    if (existsSync(path.join(dist, "lib", "prisma.js"))) {
      return pathToFileURL(`${dist}${path.sep}`);
    }
  }
  return null;
}

const DIST = findDist();

/** Titles and bodies copied verbatim from the four production call sites. */
function buildMessage(scenario, { course, due, learnerName }) {
  switch (scenario) {
    case "assigned":
      return {
        title: "كورس جديد اتضاف لك",
        body: `تم إضافة كورس ${course} لك، وآخر موعد لتسليمه هو ${due}.`,
      };
    case "redo":
      return {
        title: "مطلوب منك إعادة الكورس",
        body: `لم يصل أداؤك للمستوى المطلوب في كورس ${course}، لذلك يجب عليك إعادة مشاهدته مرة أخرى، من فضلك.`,
      };
    case "due-soon":
      return {
        title: "تذكير: كورس هيسلم بكرة",
        body: `لا تنسى تسلّم كورس ${course}، آخر موعد هو بكره.`,
      };
    case "overdue":
      return {
        title: "كورس متأخر",
        body: `${learnerName} لم يسلم كورس ${course} بعد، وهو متأخر عنه.`,
      };
    default:
      return {
        title: "اختبار الإشعارات",
        body: "رسالة تجريبية من سكربت الاختبار — لو ظهرت لك فخدمة الإشعارات تعمل.",
      };
  }
}

function parseArgs(argv) {
  const [command = "list", ...rest] = argv;
  const flags = { _: [] };
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      flags._.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  return { command, flags };
}

function pushServiceHost(endpoint) {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint.slice(0, 40);
  }
}

function dateOnly(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

function tomorrow() {
  return dateOnly(new Date(Date.now() + 86_400_000));
}

async function loadModules() {
  if (!DIST) {
    console.error(
      "تعذّر إيجاد dist/src — ابنِ الباك إند أولًا (npm run build)، أو شغّل السكربت داخل حاوية api حيث dist/ موجودة.",
    );
    process.exit(1);
  }
  const { prisma } = await import(new URL("lib/prisma.js", DIST));
  const service = await import(
    new URL("modules/notifications/notifications.service.js", DIST)
  );
  return { prisma, service };
}

/** `--to` accepts an id, a phone, or a case-insensitive fragment of the name. */
async function resolveTargets(prisma, to) {
  const users = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      phone: true,
      role: true,
      branchId: true,
      branch: { select: { name: true } },
      pushSubscriptions: {
        select: { id: true, endpoint: true, p256dh: true, auth: true, createdAt: true },
      },
    },
    orderBy: { name: "asc" },
  });

  if (to === "all") return users;

  const needle = String(to).trim().toLowerCase();
  return users.filter(
    (user) =>
      user.id.toLowerCase() === needle ||
      user.phone.toLowerCase() === needle ||
      user.name.toLowerCase().includes(needle),
  );
}

async function listCommand(prisma, service) {
  const users = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      phone: true,
      role: true,
      branch: { select: { name: true } },
      pushSubscriptions: {
        select: { id: true, endpoint: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { name: "asc" },
  });

  const subscribed = users.filter((user) => user.pushSubscriptions.length > 0);
  const totalSubs = subscribed.reduce((sum, user) => sum + user.pushSubscriptions.length, 0);

  console.log("== إعداد VAPID ==");
  console.log(`  subject:      ${process.env.VAPID_SUBJECT ?? "(غير معرّف)"}`);
  console.log(`  public key:   ${service.getVapidPublicKey().slice(0, 24)}…`);
  console.log(`  private key:  ${process.env.VAPID_PRIVATE_KEY ? "موجودة" : "مفقودة"}`);
  console.log(
    `  قارن المفتاح العام بـ: curl http://localhost:8090/api/v1/notifications/vapid-public-key`,
  );

  console.log("\n== الاشتراكات ==");
  console.log(
    `  ${subscribed.length} مستخدم لديهم ${totalSubs} اشتراك، من أصل ${users.length} مستخدم نشط.`,
  );

  for (const user of subscribed) {
    console.log(
      `\n  ${user.name} — ${user.role} — فرع: ${user.branch?.name ?? "—"} — هاتف: ${user.phone}`,
    );
    console.log(`    id: ${user.id}`);
    for (const sub of user.pushSubscriptions) {
      console.log(
        `    · ${pushServiceHost(sub.endpoint)}  منذ ${dateOnly(sub.createdAt)}  آخر استخدام ${dateOnly(sub.updatedAt)}`,
      );
    }
  }

  const silent = users.filter((user) => user.pushSubscriptions.length === 0);
  if (silent.length > 0) {
    console.log(`\n== بلا اشتراك (${silent.length}) ==`);
    for (const user of silent) {
      console.log(`  ${user.name} — ${user.role} — هاتف: ${user.phone} — id: ${user.id}`);
    }
  }

  if (subscribed.length === 0) {
    console.log(
      "\nلا يوجد أي اشتراك، فلن يصل إشعار لأي مستخدم: افتح البوابة في المتصفح، اقبل إذن الإشعارات،",
    );
    console.log(
      "ثم تأكد من نجاح POST /api/v1/notifications/subscribe (شبكة المتصفح) قبل تجربة send.",
    );
    return 1;
  }
  return 0;
}

async function sendCommand(prisma, service, flags) {
  const scenario = flags.scenario === true || !flags.scenario ? "ping" : String(flags.scenario);
  if (!SCENARIOS.includes(scenario)) {
    console.error(`سيناريو غير معروف: ${scenario}. المتاح: ${SCENARIOS.join("، ")}`);
    return 1;
  }
  if (!flags.to) {
    console.error("حدد المستلم: --to <id|phone|name-part|all>");
    return 1;
  }
  if (scenario === "overdue" && flags.to === "all") {
    console.error("سيناريو overdue يرسل لمديري فرع متدرّب واحد، فاختر متدرّبًا محددًا بـ --to.");
    return 1;
  }

  const mode = flags.mode === true || !flags.mode ? "service" : String(flags.mode);
  if (mode !== "service" && mode !== "raw") {
    console.error(`وضع غير معروف: ${mode}. المتاح: service أو raw.`);
    return 1;
  }

  const dryRun = Boolean(flags["dry-run"]);
  const targets = await resolveTargets(prisma, flags.to);
  if (targets.length === 0) {
    console.error(`لا يوجد مستخدم نشط مطابق لـ "${flags.to}".`);
    return 1;
  }

  let failures = 0;
  for (const target of targets) {
    // The overdue notice is read by the branch managers, exactly like the 9 AM cron.
    const recipients =
      scenario === "overdue"
        ? await prisma.user.findMany({
            where: { branchId: target.branchId, role: "MANAGER", status: "ACTIVE" },
            select: {
              id: true,
              name: true,
              pushSubscriptions: {
                select: { id: true, endpoint: true, p256dh: true, auth: true },
              },
            },
          })
        : [target];

    const newest = await prisma.userCourseAssignment.findFirst({
      where: { user_id: target.id, hidden: false },
      orderBy: { due_date: "desc" },
      select: { due_date: true, course: { select: { title: true } } },
    });
    const course = flags.course && flags.course !== true ? String(flags.course) : (newest?.course.title ?? "كورس تجريبي");
    const due = flags.due && flags.due !== true ? String(flags.due) : (newest ? dateOnly(newest.due_date) : tomorrow());
    const message = buildMessage(scenario, { course, due, learnerName: target.name });

    console.log(`\n== ${target.name} (${target.role}) — سيناريو: ${scenario} ==`);
    console.log(`  الكورس: ${course}   آخر موعد: ${due}`);
    console.log(`  العنوان: ${message.title}`);
    console.log(`  النص:    ${message.body}`);
    if (recipients.length === 0) {
      console.log(
        `  المستلمون: لا أحد — لا يوجد مدير فرع (MANAGER) نشط في فرع "${target.branch?.name ?? "—"}"،`,
      );
      console.log("  ولهذا إشعار التأخر لا يصل لأي شخص حاليًا (نفس سلوك الـ cron).");
      continue;
    }
    console.log(`  المستلمون: ${recipients.map((user) => user.name).join("، ")}`);

    if (dryRun) {
      console.log("  (dry-run — لم يُرسل شيء)");
      continue;
    }

    for (const recipient of recipients) {
      const subs = recipient.pushSubscriptions ?? [];
      if (subs.length === 0) {
        console.log(`  · ${recipient.name}: لا يوجد اشتراك push — لن يصله شيء.`);
        failures += 1;
        continue;
      }

      if (mode === "service") {
        const before = subs.length;
        await service.sendPushNotification(recipient.id, message.title, message.body);
        const after = await prisma.userPushSubscription.count({
          where: { userId: recipient.id },
        });
        console.log(`  · ${recipient.name}: أُرسلت إلى ${before} اشتراك.`);
        if (after < before) {
          console.log(`    حُذف ${before - after} اشتراك ميت (404/410) أثناء الإرسال.`);
        }
        continue;
      }

      const payload = JSON.stringify(message);
      for (const sub of subs) {
        const host = pushServiceHost(sub.endpoint);
        try {
          const response = await webpushSend(sub, payload);
          console.log(`  · ${recipient.name} → ${host}: ✓ ${response.statusCode}`);
        } catch (error) {
          failures += 1;
          const detail = error?.statusCode
            ? `HTTP ${error.statusCode} ${error?.body ?? ""}`.trim()
            : error?.message;
          console.log(`  · ${recipient.name} → ${host}: ✗ ${detail}`);
          if (error?.statusCode === 404 || error?.statusCode === 410) {
            console.log("    الاشتراك ميت (المتصفح ألغاه) — شغّل السكربت بوضع service ليُحذف تلقائيًا.");
          }
        }
      }
    }
  }

  if (!dryRun) {
    console.log(
      "\nراقب المتصفح الآن: الإشعار يظهر حتى لو كان التبويب مغلقًا طالما المتصفح نفسه يعمل.",
    );
  }
  return failures > 0 ? 1 : 0;
}

/** Raw mode talks to web-push directly so each HTTP status is visible. */
let webpushSend;

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const { prisma, service } = await loadModules();

  if (flags.mode === "raw") {
    const webpush = (await import("web-push")).default;
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    webpushSend = (sub, payload) =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
      );
  }

  let exitCode;
  if (command === "list") {
    exitCode = await listCommand(prisma, service);
  } else if (command === "send") {
    exitCode = await sendCommand(prisma, service, flags);
  } else {
    console.error(`أمر غير معروف: ${command}. المتاح: list أو send.`);
    exitCode = 1;
  }

  await prisma.$disconnect();
  process.exit(exitCode);
}

main().catch(async (error) => {
  console.error("فشل السكربت:", error?.message ?? error);
  process.exit(1);
});
