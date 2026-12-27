import type { Actor, Item, PermissionName, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { hotbarItemRolls } from "./hotbar-actor-sheets.js";
import { PersonalHotbar } from "./personal-hotbar.js";

const actor = { id: "hero", name: "The Warden", campaignId: "camp", ownerUserId: "player", systemId: "generic-fantasy", data: {} } as Actor;
const item: Item = {
  id: "vial", type: "consumable", name: "Starlight tonic", campaignId: actor.campaignId, systemId: actor.systemId,
  createdAt: "2026-12-17T10:00:00Z", updatedAt: "2026-12-17T10:00:00Z",
  actorId: actor.id, data: { healingFormula: "2d4+2", quantity: 3, description: "Owner details" }
};
const token = { id: "piece", name: "Fox", sceneId: "map", actorId: actor.id } as Token;
const permissions: PermissionName[] = ["scene.read", "token.read", "token.move", "actor.read", "actor.updateOwned", "chat.read", "chat.write"];

afterEach(() => vi.unstubAllGlobals());

it("only offers the pinned item's matching sheet actions, excluding depleted and transferred items", () => {
  const healing = { id: "item-vial-healing", label: "Drink", formula: "2d4+2" };
  const sheet = { quickRolls: [healing, { ...healing, id: "item-vial-2-healing" }, { ...healing, id: "item-vial-effect" }] };
  expect(hotbarItemRolls(actor, item, sheet)).toEqual([healing]);
  expect(hotbarItemRolls(actor, item)).toEqual([]);
  expect(hotbarItemRolls(actor, item, { quickRolls: sheet.quickRolls.slice(1) })).toEqual([]);
  for (const changed of [{ data: { ...item.data, quantity: 0 } }, { actorId: "former" }, { campaignId: "else" }, { systemId: "new" }]) {
    expect(hotbarItemRolls(actor, { ...item, ...changed }, sheet)).toEqual([]);
  }
});

it("resolves navigation and draft shortcuts from current authorized data without relying on dice access", () => {
  const slots = [
    { kind: "item", actorId: actor.id, itemId: item.id }, { kind: "sheet", actorId: actor.id },
    { kind: "token", sceneId: token.sceneId, tokenId: token.id }, { kind: "chat", draft: "gm" },
    { kind: "formula", formula: "1d20" },
  ];
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => JSON.stringify(slots[Number(key.slice(-1))]) } });
  const noop = vi.fn();
  const render = (hero: Actor, bag: Item[], rights: PermissionName[]) => renderToStaticMarkup(
    <PersonalHotbar storagePrefix="key" campaignId="camp" userId="player" actors={[hero]} sceneId="map" tokens={[token]}
      items={bag} assets={[]} tables={[]} savedFormulas={[]} permissions={rights} onDrawTable={noop} onActorRoll={noop} onDeclarativeRoll={noop}
      onDiceRoll={noop} onOpenActor={noop} onSelectToken={noop} onDraftChat={noop} onError={noop} />
  );
  const html = render(actor, [item], permissions);
  expect(html).toContain("Slot 1: Starlight tonic x3 (The Warden)");
  expect(html).toContain("Slot 2: The Warden (Open sheet)");
  expect(html).toContain("Slot 3: Fox (Select token)");
  expect(html).toContain("Slot 4: Message GMs (Draft)");
  expect(html).toContain("Slot 5: Unavailable");
  expect(html).not.toContain("Owner details");
  const transferred = render({ ...actor, ownerUserId: "other" }, [item], permissions);
  expect(transferred).not.toMatch(/Starlight tonic|Warden|Fox/);
  expect(transferred).toContain("Slot 1: Unavailable");
  const revoked = render(actor, [], []);
  expect(revoked).not.toMatch(/Starlight tonic|Warden|Fox|Message GMs/);
  expect(noop).not.toHaveBeenCalled();
});

it("uses one contextual Actions label when the selected character supplies an unpinned page", () => {
  const noop = vi.fn();
  const html = renderToStaticMarkup(<PersonalHotbar storagePrefix="empty" campaignId="camp" userId="player"
    actors={[actor]} selectedActorId={actor.id} sceneId="map" tokens={[token]} items={[]} assets={[]} tables={[]}
    savedFormulas={[]} permissions={permissions} onDrawTable={noop} onActorRoll={noop} onDeclarativeRoll={noop}
    onDiceRoll={noop} onOpenActor={noop} onSelectToken={noop} onDraftChat={noop} onError={noop} />);
  expect(html).toContain('aria-label="Actions for The Warden"');
  expect(html).toContain('aria-expanded="false"');
  const toggle = html.match(/<button\b[^>]*class="hotbar-switch"[^>]*>(.*?)<\/button>/s);
  expect(toggle?.[1]?.replace(/<[^>]*>/g, "")).toBe("Actions");
  expect(html).not.toContain("Act with");
});
