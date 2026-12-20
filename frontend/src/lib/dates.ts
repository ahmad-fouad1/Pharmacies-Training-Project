/** Returns tomorrow's local calendar date as YYYY-MM-DD (minimum selectable future date). */
export function tomorrowLocalDate(): string {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const day = String(tomorrow.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** True when a YYYY-MM-DD value is strictly in the future relative to today's local date. */
export function isFutureDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return value >= tomorrowLocalDate();
}
