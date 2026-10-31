import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Reference data for a fresh deployment: the branches and job titles the
// account-request form and the roster filters offer. Row ids are opaque
// (existing databases mix UUIDs with hand-made keys), so rows are matched on
// their unique name and only inserted when missing — this never renames,
// re-parents or deletes anything, and running it twice is a no-op.
const BRANCH_NAMES = [
  "الادارة",
  "المعمل",
  "فرع ابو سليمان",
  "فرع سيدي بشر",
  "فرع المنشية",
  "فرع شارع 10",
  "فرع اسكوت",
];

const JOB_NAMES = [
  "account manager",
  "DOCTOR",
  "Pharmacist",
  "HR",
  "delivery",
];

async function main() {
  const existingBranches = new Set(
    (await prisma.branch.findMany({ select: { name: true } })).map((row) => row.name),
  );
  const missingBranches = BRANCH_NAMES.filter((name) => !existingBranches.has(name));
  if (missingBranches.length > 0) {
    await prisma.branch.createMany({
      data: missingBranches.map((name) => ({ id: randomUUID(), name })),
    });
  }

  const existingJobs = new Set(
    (await prisma.job.findMany({ select: { name: true } })).map((row) => row.name),
  );
  const missingJobs = JOB_NAMES.filter((name) => !existingJobs.has(name));
  if (missingJobs.length > 0) {
    await prisma.job.createMany({
      data: missingJobs.map((name) => ({ id: randomUUID(), name })),
    });
  }

  console.log(
    `Branches: ${missingBranches.length} created, ${existingBranches.size} already present.`,
  );
  for (const name of missingBranches) console.log(`  + ${name}`);
  console.log(`Jobs: ${missingJobs.length} created, ${existingJobs.size} already present.`);
  for (const name of missingJobs) console.log(`  + ${name}`);
}

main()
  .catch((error) => {
    console.error("Reference data seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
