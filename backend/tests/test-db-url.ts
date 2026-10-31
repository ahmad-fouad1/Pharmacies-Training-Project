/** The schema the integration suite may write to. Never the development one. */
export const TEST_DATABASE_NAME = "company_training_test";

/** Reuse the development connection string with only the database name swapped. */
export function withTestDatabase(devUrl: string): string {
  const url = new URL(devUrl);
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.toString();
}
