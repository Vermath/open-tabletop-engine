import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { MapAsset } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

// Unique local fixtures, so cleanup can never retire existing campaign art.
export async function uploadTokenImage(page: Page, request: APIRequestContext, name: string, day: boolean) {
  const id = randomUUID().slice(0, 6);
  const data = await page.evaluate(({ day, id }) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 180;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = day ? "#8c4629" : "#182346";
    ctx.fillRect(0, 0, 180, 180);
    ctx.fillStyle = "#" + id;
    ctx.fillRect(1, 1, 3, 3);
    ctx.fillStyle = day ? "#ffdc73" : "#d0f3ff";
    ctx.font = "120px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(day ? "☀" : "☾", 90, 96);
    return canvas.toDataURL().split(",")[1]!;
  }, { id, day });
  const response = await request.post(campaign + "/assets/upload", {
    headers: { ...mutation(), "content-type": "image/png", "x-asset-name": name + "-" + id + ".png" }, data: Buffer.from(data, "base64"),
  });
  expect(response.ok(), await response.text()).toBe(true);
  const upload = await response.json();
  expect(upload.deduplicated).toBe(false);
  return upload.asset as MapAsset;
}

export async function tokenSettings(page: Page, token: Locator) {
  await selectInspectorPanel(page, "Actors");
  await token.click();
  const settings = page.locator(".inspector details.actor-token-editor");
  await expect(settings).toBeVisible();
  if (!await settings.evaluate((element) => (element as HTMLDetailsElement).open)) await settings.locator(":scope > summary").click();
  return settings;
}

export async function retireTokenImage(request: APIRequestContext, asset: MapAsset) {
  const retired = await request.patch(tableApi + "/assets/" + asset.id + "/lifecycle", {
    headers: mutation(), data: { expectedUpdatedAt: asset.updatedAt, status: "deleted" },
  });
  expect(retired.ok(), await retired.text()).toBe(true);
}
