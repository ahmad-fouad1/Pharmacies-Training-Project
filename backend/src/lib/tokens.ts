import { createHash, randomBytes } from "node:crypto";

export interface GeneratedToken {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
}

export function generateSecureToken(byteLength = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 16) {
    throw new Error("Token byte length must be an integer >= 16.");
  }

  return randomBytes(byteLength).toString("hex");
}

export function hashToken(rawToken: string): string {
  if (!rawToken || typeof rawToken !== "string") {
    throw new Error("A valid token is required.");
  }

  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function createSecureToken(
  ttlMinutes: number,
  byteLength = 32,
): GeneratedToken {
  if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0) {
    throw new Error("Token TTL must be greater than zero.");
  }

  const rawToken = generateSecureToken(byteLength);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  return { rawToken, tokenHash, expiresAt };
}

export function isTokenExpired(expiresAt: Date): boolean {
  return expiresAt.getTime() <= Date.now();
}
