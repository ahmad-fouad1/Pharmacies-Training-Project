const INVISIBLE_FORMAT_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function stripInvisibleChars(value: string): string {
  return value.replace(INVISIBLE_FORMAT_CHARS, "").replace(/\u00A0/g, " ");
}

export function toAsciiDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0));
}

export function toArabicIndicDigits(value: string): string {
  return value.replace(/[0-9]/g, (ch) =>
    String.fromCharCode(0x0660 + (ch.charCodeAt(0) - 0x30)),
  );
}

export function normalizePhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = toAsciiDigits(stripInvisibleChars(raw)).trim();
  if (!cleaned) return "";

  const compact = cleaned.replace(/[\s\-().]/g, "");
  const egyptPrefix = /^(?:\+20|0020|20)(0?1\d{9})$/.exec(compact);
  if (egyptPrefix) {
    return egyptPrefix[1].startsWith("0") ? egyptPrefix[1] : `0${egyptPrefix[1]}`;
  }
  return compact;
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return stripInvisibleChars(raw).trim().toLowerCase();
}

export function normalizeLoginInput(input: {
  phone?: unknown;
  email?: unknown;
}): { phone: string; email: string } {
  const rawPhone = typeof input.phone === "string" ? stripInvisibleChars(input.phone).trim() : "";
  const rawEmail = typeof input.email === "string" ? stripInvisibleChars(input.email).trim() : "";

  if (rawPhone && rawEmail) {
    return { phone: normalizePhone(rawPhone), email: normalizeEmail(rawEmail) };
  }

  if (rawPhone) {
    return { phone: normalizePhone(rawPhone), email: "" };
  }

  if (rawEmail) {
    // Older or un-normalized clients can misclassify a copied or malformed phone number
    // (including +-prefixed numbers or BiDi-wrapped digits) as an email field when no '@' is present.
    if (!rawEmail.includes("@")) {
      const candidatePhone = normalizePhone(rawEmail);
      if (/^\+?\d+$/.test(candidatePhone)) {
        return { phone: candidatePhone, email: "" };
      }
    }
    return { phone: "", email: normalizeEmail(rawEmail) };
  }

  return { phone: "", email: "" };
}
