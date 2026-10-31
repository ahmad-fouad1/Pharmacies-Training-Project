/**
 * Create the throwaway schema the integration suite writes to.
 *
 *   npm run test:db        then   USE_TEST_DB=1 npm test
 *
 * Only `company_training_test` is ever touched: the connection for CREATE
 * DATABASE goes to the `postgres` maintenance database, and the schema is then
 * pushed into the new one. Nothing here reads or modifies the development
 * schema.
 */
import "dotenv/config";

import { execFileSync } from "node:child_process";

import { PrismaClient } from "@prisma/client";

import { TEST_DATABASE_NAME, withTestDatabase } from "../tests/test-db-url";

async function main() {
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) throw new Error("DATABASE_URL must be set so its host and credentials can be reused.");

  const testUrl = withTestDatabase(devUrl);
  const maintenance = new URL(devUrl);
  maintenance.pathname = "/postgres";

  const client = new PrismaClient({
    datasources: { db: { url: maintenance.toString() } },
  });

  try {
    const found = await client.$queryRaw<Array<{ one: number }>>`
      SELECT 1 AS one FROM pg_database WHERE datname = ${TEST_DATABASE_NAME}
    `;

    if (found.length === 0) {
      // The name is a constant in this file, never input, so quoting is enough.
      await client.$executeRawUnsafe(`CREATE DATABASE "${TEST_DATABASE_NAME}"`);
      console.log(`created ${TEST_DATABASE_NAME}`);
    } else {
      console.log(`${TEST_DATABASE_NAME} already exists`);
    }
  } finally {
    await client.$disconnect();
  }

  // `db push` rather than `migrate deploy`: the migration history in this
  // repository contains hand-written SQL that cannot run against an empty
  // database, and the test schema only has to match schema.prisma. Resetting
  // keeps every run identical; this URL always points at company_training_test.
  const prismaCli = require.resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "db", "push", "--force-reset", "--skip-generate"], {
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: "inherit",
  });

  console.log(`schema pushed to ${TEST_DATABASE_NAME}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
