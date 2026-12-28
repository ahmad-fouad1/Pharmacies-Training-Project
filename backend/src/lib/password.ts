import bcrypt from "bcryptjs";

import {
  stripInvisibleChars,
  toArabicIndicDigits,
  toAsciiDigits,
} from "./identifiers";

const BCRYPT_ROUNDS = 12;

/**
 * Canonicalizes a password before hashing so invisible BiDi copy-paste marks,
 * NFC/NFD composition differences, outer whitespace from mobile keyboard word
 * chips, and Arabic-Indic/Persian digits (emitted on Arabic mobile keyboards
 * when show-password toggles input type="text") never create an un-typeable hash.
 */
export function normalizePasswordForStorage(password: string): string {
  return toAsciiDigits(stripInvisibleChars(password.normalize("NFC"))).trim();
}

export function hashPassword(password: string) {
  return bcrypt.hash(normalizePasswordForStorage(password), BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, passwordHash: string) {
  return bcrypt.compare(password, passwordHash);
}

export interface PasswordVerificationResult {
  matched: boolean;
  needsRehash: boolean;
  canonicalPassword: string;
}

/**
 * Verifies a login password while remaining backwards-compatible with existing
 * hashes that were created before canonicalization (e.g. containing Eastern
 * Arabic-Indic digits `٠-٩`, invisible WhatsApp BiDi marks, or outer whitespace).
 */
export async function verifyPasswordWithFallback(
  rawPassword: string,
  passwordHash: string,
): Promise<PasswordVerificationResult> {
  const canonicalPassword = normalizePasswordForStorage(rawPassword);

  if (await bcrypt.compare(rawPassword, passwordHash)) {
    return {
      matched: true,
      needsRehash:
        rawPassword !== canonicalPassword &&
        canonicalPassword.length >= 8 &&
        canonicalPassword.length <= 128,
      canonicalPassword,
    };
  }

  if (canonicalPassword && canonicalPassword !== rawPassword) {
    if (await bcrypt.compare(canonicalPassword, passwordHash)) {
      return {
        matched: true,
        needsRehash: false,
        canonicalPassword,
      };
    }
  }

  if (/\d/.test(canonicalPassword)) {
    const arabicIndicVariant = toArabicIndicDigits(canonicalPassword);
    if (
      arabicIndicVariant !== rawPassword &&
      arabicIndicVariant !== canonicalPassword &&
      (await bcrypt.compare(arabicIndicVariant, passwordHash))
    ) {
      return {
        matched: true,
        needsRehash:
          canonicalPassword.length >= 8 && canonicalPassword.length <= 128,
        canonicalPassword,
      };
    }
  }

  return {
    matched: false,
    needsRehash: false,
    canonicalPassword,
  };
}
