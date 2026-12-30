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

export function normalizeIdentifier(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return toAsciiDigits(stripInvisibleChars(raw)).trim();
}

export function normalizePhone(raw: unknown): string {
  return normalizeIdentifier(raw);
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return stripInvisibleChars(raw).trim().toLowerCase();
}

export function normalizeLoginInput(input: {
  identifier?: unknown;
  phone?: unknown;
  email?: unknown;
}): { identifier: string; phone: string; email: string } {
  const rawIdentifier =
    typeof input.identifier === "string" ? normalizeIdentifier(input.identifier) : "";
  const rawPhone =
    typeof input.phone === "string" ? normalizePhone(input.phone) : "";
  const rawEmail =
    typeof input.email === "string" ? normalizeEmail(input.email) : "";

  return {
    identifier: rawIdentifier || rawPhone || rawEmail,
    phone: rawPhone,
    email: rawEmail,
  };
}
