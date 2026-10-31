import { randomUUID } from "node:crypto";
import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import { hashPassword } from "../src/lib/password";

const prisma = new PrismaClient();

async function main() {
  const branch = await prisma.branch.upsert({
    where: { name: "Main Branch" },
    update: {},
    create: {
      id: randomUUID(),
      name: "Main Branch",
    },
  });

  const adminJob = await prisma.job.upsert({
    where: { name: "AI" },
    update: {},
    create: {
      id: randomUUID(),
      name: "AI",
    },
  });

  const studentJob = await prisma.job.upsert({
    where: { name: "DOCTOR" },
    update: {},
    create: {
      id: randomUUID(),
      name: "DOCTOR",
    },
  });

  const passwordHash = await hashPassword("admin123");

  const admin = await prisma.user.upsert({
    where: { phone: "01144384386" },
    update: {
      name: "Ahmed System Admin",
      email: "ahmedmohamedfouad101@gmail.com",
      passwordHash,
      gender: "MALE",
      jobId: adminJob.id,
      status: UserStatus.ACTIVE,
      role: UserRole.ADMIN,
      branchId: branch.id,
    },
    create: {
      id: randomUUID(),
      name: "Ahmed System Admin",
      email: "ahmedmohamedfouad101@gmail.com",
      passwordHash,
      phone: "01144384386",
      gender: "MALE",
      jobId: adminJob.id,
      status: UserStatus.ACTIVE,
      role: UserRole.ADMIN,
      branchId: branch.id,
    },
  });

  const student = await prisma.user.upsert({
    where: { phone: "01000000003" },
    update: {
      name: "Demo Student",
      email: "student@example.com",
      passwordHash,
      gender: "FEMALE",
      jobId: studentJob.id,
      status: UserStatus.ACTIVE,
      role: UserRole.STUDENT,
      branchId: branch.id,
    },
    create: {
      id: randomUUID(),
      name: "Demo Student",
      email: "student@example.com",
      passwordHash,
      phone: "01000000003",
      gender: "FEMALE",
      jobId: studentJob.id,
      status: UserStatus.ACTIVE,
      role: UserRole.STUDENT,
      branchId: branch.id,
    },
  });

  console.log("Seed complete.");
  console.log(`Admin login: ${admin.email} or ${admin.phone}`);
  console.log(`Demo student login: ${student.email} or ${student.phone}`);
  console.log("Demo password for both accounts: admin123");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
