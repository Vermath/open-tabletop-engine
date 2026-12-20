export const seededDemoUnavailableMessage = "Seeded demo data is not available in this database. Try Blank Canvas or sign in with an account.";

export function seededDemoLoginErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return /invalid login credentials/i.test(message) ? seededDemoUnavailableMessage : message;
}
