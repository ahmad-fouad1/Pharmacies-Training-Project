import { randomUUID } from "node:crypto";

import { z } from "zod";

/** Every primary key in this schema is an application-generated UUID string. */
export function newId(): string {
  return randomUUID();
}

export const idParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export type IdParam = z.infer<typeof idParamSchema>;
