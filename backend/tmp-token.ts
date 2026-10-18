import { prisma } from "./src/lib/prisma";
import { signAccessToken } from "./src/lib/jwt";

async function main() {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true, name: true, role: true },
  });
  console.log("admins:", JSON.stringify(admins));
  if (!admins[0]) return;
  console.log("TOKEN_START");
  console.log(signAccessToken({ sub: admins[0].id, role: "ADMIN" }));
  console.log("TOKEN_END");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
