import type { Gender } from "@prisma/client";

import { prisma } from "../../lib/prisma";
import { assignPathToStudents } from "./path.service";

export type AutoAssignProfile = { gender: Gender; jobId: string };

export type MatchedAutoPath = {
  pathId: string;
  name: string;
  courses: Array<{ id: string; title: string }>;
};

function matchesProfile(
  rules: Array<{ kind: string; value: string }>,
  profile: AutoAssignProfile,
): boolean {
  // A path with no rules is assigned to every new learner.
  if (rules.length === 0) return true;
  return rules.some((rule) =>
    rule.kind === "GENDER" ? rule.value === profile.gender : rule.value === profile.jobId,
  );
}

/** Enabled paths the profile matches, each with its ordered courses. Paths with no courses are omitted — nothing could be assigned from them. */
export async function findMatchingAutoPaths(profile: AutoAssignProfile): Promise<MatchedAutoPath[]> {
  const paths = await prisma.learningPath.findMany({
    where: { auto_assign_enabled: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      autoRules: { select: { kind: true, value: true } },
      courses: {
        orderBy: { course_order: "asc" },
        select: { course: { select: { id: true, title: true } } },
      },
    },
  });

  return paths
    .filter((path) => path.courses.length > 0 && matchesProfile(path.autoRules, profile))
    .map((path) => ({
      pathId: path.id,
      name: path.name,
      courses: path.courses.map((entry) => entry.course),
    }));
}

/**
 * Assign every matching path to the user, reusing the manual path-assign
 * pipeline (enrollment, per-course outcomes, due dates and push notifications).
 * `pathIds` narrows the selection to what the admin confirmed. Failures are
 * per-path: one broken path must never fail the account activation that
 * triggered this.
 */
export async function autoAssignPathsToUser(
  userId: string,
  profile: AutoAssignProfile,
  pathIds?: string[],
): Promise<Array<{ pathId: string; name: string }>> {
  const matches = await findMatchingAutoPaths(profile);
  const wanted = pathIds ? new Set(pathIds) : null;
  const selected = wanted ? matches.filter((path) => wanted.has(path.pathId)) : matches;

  const assigned: Array<{ pathId: string; name: string }> = [];
  for (const path of selected) {
    try {
      await assignPathToStudents(path.pathId, [userId]);
      assigned.push({ pathId: path.pathId, name: path.name });
    } catch (error) {
      console.error(
        `[auto-assign] Failed to assign path ${path.pathId} to user ${userId}:`,
        error,
      );
    }
  }
  return assigned;
}
