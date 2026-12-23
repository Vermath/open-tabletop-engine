import { expect, type Page } from "@playwright/test";

export interface FirstOwner { campaign: string; email: string; password: string; name?: string; vault?: boolean }

/** Answer the wizard's questions on a new server. He then opens the table with his AI question still up. */
export async function answerFirstRunWizard(page: Page, { campaign, email, password, name = "Winter host", vault = false }: FirstOwner) {
  await expect(page.getByRole("heading", { name: "Welcome to your new table", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Let's begin", exact: true }).click();
  await page.getByRole("textbox", { name: "Owner display name" }).fill(name);
  await page.getByRole("textbox", { name: "Owner email" }).fill(email);
  await page.getByLabel("Owner password").fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("radio", { name: vault ? /^The Ember Vault/ : /^An empty map/ }).check();
  await page.getByRole("textbox", { name: "Initial campaign name" }).fill(campaign);
  await page.getByRole("button", { name: "Make my table", exact: true }).click();
}

/** A new server's owner, straight to their table: AI and invitations wait for later. */
export async function createFirstOwner(page: Page, owner: FirstOwner) {
  await answerFirstRunWizard(page, owner);
  const wizard = page.getByRole("dialog", { name: "Turn on AI?", exact: true });
  await expect(wizard).toBeVisible({ timeout: 30_000 });
  await wizard.getByRole("button", { name: "Close setup", exact: true }).click();
  await expect(wizard).toBeHidden();
}
