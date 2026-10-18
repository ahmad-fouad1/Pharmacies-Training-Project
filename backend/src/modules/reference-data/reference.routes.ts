import { Router } from "express";

import { prisma } from "../../lib/prisma";

export const referenceRouter = Router();

// Public on purpose: the signup form needs valid branch and job ids before any
// account exists, and these lists carry no personal data.
referenceRouter.get("/branches", async (_req, res) => {
  const branches = await prisma.branch.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return res.status(200).json({ branches });
});

referenceRouter.get("/jobs", async (_req, res) => {
  const jobs = await prisma.job.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return res.status(200).json({ jobs });
});
