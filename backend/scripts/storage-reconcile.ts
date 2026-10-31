/**
 * Compare UPLOAD_DIR against the `CourseSubmissionAttachment` table and report
 * the drift in both directions.
 *
 *   npm run storage:reconcile                  read-only report
 *   npm run storage:reconcile -- --delete-orphans   also delete unreferenced files
 *
 * A file with no row is leftovers from a request that was interrupted before its
 * transaction committed; a row with no file means the volume was not carried along
 * with the database. The second case is never "fixed" here because deleting the row
 * would silently erase a student's submission — it is only reported.
 */
import fs from "node:fs/promises";
import path from "node:path";

import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { isSafeRelativePath } from "../src/lib/storage";

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

async function main() {
  const deleteOrphans = process.argv.includes("--delete-orphans");
  const root = path.resolve(env.UPLOAD_DIR);
  const now = Date.now();

  const rows = await prisma.courseSubmissionAttachment.findMany({
    select: { id: true, submissionId: true, filePath: true },
  });
  const referenced = new Set(rows.map((row) => row.filePath));

  console.log(`Upload root : ${root}`);
  console.log(`Attachments : ${rows.length} row(s)`);

  const unsafe = rows.filter((row) => !isSafeRelativePath(row.filePath));
  for (const row of unsafe) {
    console.log(
      `UNSAFE PATH  ${row.filePath} (attachment ${row.id}) — must be submissions/<submissionId>/<file>`,
    );
  }

  const missing: string[] = [];
  for (const row of rows) {
    if (!isSafeRelativePath(row.filePath)) continue;
    try {
      await fs.stat(path.resolve(root, row.filePath));
    } catch {
      missing.push(row.filePath);
    }
  }
  for (const filePath of missing) {
    console.log(`FILE MISSING ${filePath}`);
  }

  const orphans: string[] = [];
  const staleStaging: string[] = [];
  const directories: string[] = [];

  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw error;
      return;
    }

    for (const entry of entries) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        directories.push(absolute);
        await walk(absolute);
        continue;
      }
      if (!entry.isFile()) continue;

      const relative = path.relative(root, absolute).replaceAll("\\", "/");
      if (relative.startsWith("staging/")) {
        const { mtimeMs } = await fs.stat(absolute);
        if (now - mtimeMs >= STALE_AFTER_MS) staleStaging.push(absolute);
        continue;
      }

      if (!referenced.has(relative)) orphans.push(relative);
    }
  }

  await walk(root);

  for (const relative of orphans) {
    console.log(`ORPHAN FILE  ${relative}`);
  }
  for (const absolute of staleStaging) {
    console.log(`STALE STAGE  ${absolute}`);
  }

  // A submission directory with no files left is residue of a completed cleanup.
  // The staging folder is skipped: the running server assumes it exists.
  const stagingDirectory = path.join(root, "staging");
  const emptied: string[] = [];
  for (const absolute of directories) {
    if (absolute === stagingDirectory) continue;
    if ((await fs.readdir(absolute)).length === 0) emptied.push(absolute);
  }
  for (const absolute of emptied) {
    console.log(`EMPTY DIR    ${absolute}`);
  }

  console.log(
    `\nSummary: ${missing.length} row(s) without a file, ${orphans.length} file(s) ` +
      `without a row, ${staleStaging.length} staging file(s) older than 24 h, ` +
      `${emptied.length} empty director(ies).`,
  );

  if (!deleteOrphans) {
    if (
      missing.length > 0 ||
      orphans.length > 0 ||
      staleStaging.length > 0 ||
      emptied.length > 0
    ) {
      console.log("Report only — re-run with --delete-orphans to remove them.");
    }
    return;
  }

  let removed = 0;
  for (const relative of orphans) {
    await fs.rm(path.resolve(root, relative), { force: true });
    removed += 1;
  }
  for (const absolute of staleStaging) {
    await fs.rm(absolute, { force: true });
    removed += 1;
  }
  for (const absolute of emptied.sort((a, b) => b.length - a.length)) {
    // Deepest first so a parent that becomes empty is caught on the next run.
    await fs.rm(absolute, { recursive: false, force: false }).catch(() => undefined);
  }
  console.log(`Removed ${removed} unreferenced file(s). Rows were not touched.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
