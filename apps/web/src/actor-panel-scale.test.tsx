import type { Actor, Token } from "@open-tabletop/core";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ActorPanel } from "./actor-panel.js";
import { devicePreferenceKeyForSeat } from "./table-seat.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";

const timestamp = "2026-07-17T00:00:00.000Z";

function actorFixture(index: number): Actor {
  return {
    id: `actor-${index}`,
    campaignId: "campaign-1",
    systemId: "generic-fantasy",
    name: `Sentinel ${String(index).padStart(2, "0")}`,
    type: index % 2 === 0 ? "character" : "npc",
    data: {},
    createdAt: timestamp,
    updatedAt: timestamp
  } as Actor;
}

function tokenFixture(input: Partial<Token> = {}): Token {
  return {
    id: "token-1",
    sceneId: "scene-1",
    name: "Standalone marker",
    x: 100,
    y: 150,
    width: 50,
    height: 50,
    rotation: 45,
    hidden: false,
    locked: false,
    visionEnabled: true,
    visionRadius: 60,
    disposition: "neutral",
    metadata: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...input
  };
}

describe("ActorPanel campaign-scale actor placement", () => {
  const actors = Array.from({ length: 48 }, (_, index) => actorFixture(index + 1));
  const browserWindow = globalThis.window;

  beforeAll(() => {
    vi.stubGlobal("window", { innerWidth: 1440, innerHeight: 900 });
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    if (browserWindow) vi.stubGlobal("window", browserWindow);
  });

  it("restores only known sheet choices from this exact seat and character", () => {
    const viewer = {
      id: "seat-1", userId: "user-1", user: { id: "user-1" }, campaignId: "campaign-1",
      createdAt: timestamp, role: "player", active: true, permissions: ["actor.read"],
    } as NonNullable<ComponentProps<typeof ActorPanel>["deviceSeat"]>;
    const actor = actors[0]!;
    const key = (kind: string) => devicePreferenceKeyForSeat(kind, viewer, actor.id, actor.createdAt, actor.systemId)!;
    const values = new Map([[key("sheet-tab"), '"loadout"'], [key("sheet-filter"), '"magic"']]);
    const read = vi.fn((name: string) => values.get(name) ?? null);
    vi.stubGlobal("localStorage", { getItem: read });
    const sheet = (seat = viewer, record = actor) => renderToStaticMarkup(<ActorPanel {...props()} actor={record} deviceSeat={seat} />);
    const restored = sheet();
    expect(restored).toContain('aria-label="Actor loadout sheet"');
    expect(restored).toContain('value="magic" selected=""');
    read.mockClear();
    for (const seat of [{ ...viewer, active: false }, { ...viewer, permissions: [] }, { ...viewer, campaignId: "other" }]) {
      expect(sheet(seat)).toContain('aria-label="Actor stats sheet"');
    }
    expect(read).not.toHaveBeenCalled();
    expect(sheet({ ...viewer, id: "seat-2" })).toContain('aria-label="Actor stats sheet"');
    expect(sheet(viewer, { ...actor, createdAt: "new" })).toContain('aria-label="Actor stats sheet"');
    values.set(key("sheet-filter"), '"constructor"');
    expect(sheet()).toContain('value="all" selected=""');
    values.set(key("sheet-tab"), '"unknown"');
    expect(sheet()).toContain('aria-label="Actor stats sheet"');
  });

  function props(initialPlacementSearch = ""): ComponentProps<typeof ActorPanel> {
    return {
      campaignId: "campaign-1",
      actor: actors[0],
      sheetAccess: "readable",
      currentUserId: "user-1",
      actors,
      tokens: [],
      members: [],
      assets: [],
      items: [],
      initialPlacementSearch,
      compendiumEntries: [],
      compendiumSearch: "",
      setCompendiumSearch: vi.fn(),
      compendiumStatus: "",
      updateActorHp: vi.fn(),
      adjustActorHp: vi.fn(),
      awardActorXp: vi.fn(async () => undefined),
      advancementReady: false,
      onLevelUp: vi.fn(),
      onPreviewRestActor: vi.fn(async () => ({}) as never),
      onRestActor: vi.fn(),
      onTypedDamageApplied: vi.fn(),
      updateActorData: vi.fn(),
      toggleActorCondition: vi.fn(),
      updateItemData: vi.fn(async () => undefined),
      changeActorAttunement: vi.fn(async () => undefined),
      assignItemToActor: vi.fn(async () => undefined),
      onSpellPreparationApplied: vi.fn(),
      updateToken: vi.fn(),
      onUploadTokenImage: vi.fn(async () => undefined),
      targetToken: vi.fn(),
      targetTokens: vi.fn(),
      deleteToken: vi.fn(),
      deleteActor: vi.fn(async () => undefined),
      updateTokenVision: vi.fn(async () => true),
      useActorAction: vi.fn(),
      onImportCompendiumEntry: vi.fn(async () => undefined),
      onPurchaseCompendiumEntry: vi.fn(async () => undefined),
      onPlaceActor: vi.fn(async () => undefined),
      canCreateToken: true,
      canUpdateActor: false,
      canAwardActorXp: false,
      canRestActor: false,
      canUpdateToken: false,
      canDeleteToken: false,
      canDeleteActor: false,
      canUseAction: false
    };
  }

  it("renders all actors above sixteen through the real panel", () => {
    const html = renderToStaticMarkup(<ActorPanel {...props()} />);

    expect(html).toContain("Showing 48 of 48 actors.");
    expect(html).toContain("Sentinel 48");
    expect(html.match(/aria-label="Place Sentinel/g)).toHaveLength(48);
  });

  it("makes basic checks immediately available only in a local Ember Vault trial", () => {
    const game = createVaultDemoSnapshot(timestamp);
    const hero = game.actors[0]!;
    const input = {
      ...props(), campaignId: hero.campaignId, actor: hero, actors: game.actors, currentUserId: hero.ownerUserId!,
      members: game.members, assets: game.assets, tokens: game.tokens, canUseAction: true, canUpdateActor: true
    };
    const local = renderToStaticMarkup(<ActorPanel {...input} onDemoCheck={vi.fn()} />);
    expect(local).toContain("Roll Strength check 1d20+3");
    expect(local).toContain('aria-label="Actor sheet current HP"');
    expect(local).not.toContain("actor-rest-disclosure");
    const connected = renderToStaticMarkup(<ActorPanel {...input} />);
    expect(connected).not.toContain("Roll Strength check 1d20+3");
    expect(connected).toContain("actor-rest-disclosure");
  });

  it("waits for an external sheet without inventing HP or generic actions", () => {
    const panelProps = props();
    const html = renderToStaticMarkup(<ActorPanel {...panelProps} actor={{ ...actors[0]!, systemId: "external-custom-rules" }} canDeleteActor />);
    expect(html).toContain("Loading character sheet...");
    expect(html).toContain("Sentinel 01");
    expect(html).toContain("Token settings");
    expect(html).toContain("Delete actor");
    expect(html).not.toContain('aria-label="Actor at a glance"');
    expect(html).not.toContain('aria-label="Actor sheet current HP"');
    expect(html).not.toContain('aria-label="Actor action sheet"');
    expect(html).not.toContain("1d20");
  });

  it("keeps advanced actor maintenance behind native disclosures", () => {
    const panelProps = props();
    const html = renderToStaticMarkup(<ActorPanel {...panelProps} canDeleteActor />);
    const actorDetailsStart = html.indexOf('<details class="operator-section actor-detail-disclosure actor-advanced-details"');
    const actorDetails = html.slice(actorDetailsStart);

    expect(actorDetailsStart).toBeGreaterThan(0);
    expect(actorDetails.match(/^<details[^>]*>/)?.[0]).not.toContain("open=");
    expect(actorDetails).toContain('<summary>Actor details</summary><div class="actor-detail-body">');
    expect(actorDetails).toContain('aria-label="Actor conditions"');
    expect(actorDetails).toContain('<summary>Raw actor data</summary>');
    expect(actorDetails).toContain('Delete actor');
    expect(html.slice(0, actorDetailsStart)).not.toContain('Delete actor');
    expect(html).toContain('<summary>Token settings</summary><div class="actor-detail-body actor-token-editor-body">');
    expect(html).toContain('<summary>Custom conditions &amp; rulings</summary>');
  });

  it("searches the complete roster through the real panel without losing late records", () => {
    const html = renderToStaticMarkup(<ActorPanel {...props("sentinel 48")} />);

    expect(html).toContain('value="sentinel 48"');
    expect(html).toContain("Showing 1 of 48 actors.");
    expect(html).toContain("Sentinel 48");
    expect(html).not.toContain("Sentinel 47");
  });

  it.each([
    { label: "an unlinked token", actorIndex: undefined, actorId: undefined, status: "No actor linked." },
    { label: "an unlinked token with a stale actor prop", actorIndex: 0, actorId: undefined, status: "No actor linked." },
    { label: "a token whose linked actor is unavailable", actorIndex: undefined, actorId: "missing-actor", status: "Linked actor unavailable." },
    { label: "a token paired with the wrong actor", actorIndex: 0, actorId: "actor-2", status: "Linked actor unavailable." }
  ])("keeps the full token editor available for $label", ({ actorIndex, actorId, status }) => {
    const token = tokenFixture({ actorId });
    const panelProps = props();
    const html = renderToStaticMarkup(<ActorPanel {...panelProps} actor={actorIndex === undefined ? undefined : actors[actorIndex]} token={token} tokens={[token]} canUpdateActor canUseAction canDeleteActor canUpdateToken />);
    const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0];
    const tokenSettings = html.match(/<details\b[^>]*\bactor-token-editor\b[^>]*>/)?.[0];

    expect(header).toContain(token.name);
    expect(header).toContain(">Token<");
    expect(html).toContain(status);
    expect(tokenSettings).toContain('open=""');
    for (const label of ["Token inspector name", "Token inspector actor", "Token image asset", "Token layer", "Token rotation", "Token elevation", "Token conditions", "Token auras", "Token notes", "Canvas target manager"]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).toContain('id="token-vision-enabled"');
    expect(html).toContain('id="token-dim-vision"');
    expect(html).toContain('id="token-bright-vision"');
    expect(html).toContain('id="token-senses"');
    expect(html).toContain(`value="${token.name}"`);
    if (!actorId) expect(html).toMatch(/<option\b[^>]*value=""[^>]*selected=""[^>]*>Unlinked<\/option>/);
    expect(html).not.toContain('title="Linked token"');
    expect(html).not.toContain('aria-label="Actor at a glance"');
    expect(html).not.toContain('aria-label="Actor sheet views"');
    expect(html).not.toContain('aria-label="Actor sheet current HP"');
    expect(html).not.toContain('aria-label="Actor action sheet"');
    expect(html).not.toContain('Delete actor');
  });

  it.each([
    { canUpdateActor: false, canUpdateToken: true, canDeleteToken: false },
    { canUpdateActor: true, canUpdateToken: false, canDeleteToken: true }
  ])("preserves token permissions independently of actor permissions: %j", ({ canUpdateActor, canUpdateToken, canDeleteToken }) => {
    const token = tokenFixture();
    const html = renderToStaticMarkup(<ActorPanel {...props()} actor={undefined} token={token} tokens={[token]} canUpdateActor={canUpdateActor} canUpdateToken={canUpdateToken} canDeleteToken={canDeleteToken} />);

    for (const label of ["Token inspector name", "Token inspector actor", "Token rotation", "Token notes"]) {
      const control = html.match(new RegExp(`<(?:input|select|textarea)\\b[^>]*aria-label="${label}"[^>]*>`))?.[0];
      expect(control).toBeDefined();
      expect(control?.includes('disabled=""')).toBe(!canUpdateToken);
    }
    const deleteButton = html.match(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Delete Token<\/button>/)?.[0];
    expect(deleteButton).toBeDefined();
    expect(deleteButton?.includes('disabled=""')).toBe(!canDeleteToken);
    expect(html).not.toContain('aria-label="Actor at a glance"');
  });

  it.each(["choose", "private"] as const)("keeps public identity and token controls without mounting a private sheet (%s)", (access) => {
    const actor = { ...actors[0]!, data: { hp: { current: 218, max: 310 }, note: "unknown secret" } };
    const token = tokenFixture({ actorId: actor.id, name: "Sentinel on the board" });
    const html = renderToStaticMarkup(<ActorPanel {...props()} actor={actor} token={token} tokens={[token]} sheetAccess={access} canUpdateToken />);
    expect(html).toContain(`<h2 tabindex="-1" data-character-name="${actor.id}">${actor.name}</h2>`);
    expect(html).toContain('aria-label="Token inspector name"');
    expect(html).toContain('aria-label="Private character sheet"');
    expect(html).toContain(access === "choose" ? "Choose a character" : "Ask your GM");
    expect(html).not.toMatch(/Actor at a glance|Actor sheet views|Actor details|Raw actor data|Character sheet status|unknown secret|Retry sheet/);
  });

  it("guides active participants from an empty inspector without sending a plan or creating on mount", () => {
    const start = vi.fn();
    const player = { id: "seat", userId: "user-1", user: { id: "user-1" }, campaignId: "campaign-1",
      active: true, role: "player", permissions: ["campaign.read", "actor.read", "actor.updateOwned"],
    } as NonNullable<ComponentProps<typeof ActorPanel>["deviceSeat"]>;
    const render = (seat: typeof player) => renderToStaticMarkup(<ActorPanel {...props()} actors={[]} actor={undefined}
      deviceSeat={seat} onPlanCharacter={start} onCreateCharacter={start} />);
    expect(render(player)).toContain("Open character planner");
    expect(render(player)).not.toContain("Create a character");
    expect(render({ ...player, role: "gm", permissions: ["actor.create"] })).toContain("Create a character");
    for (const seat of [{ ...player, active: false }, { ...player, userId: "other" }, { ...player, campaignId: "other" },
      { ...player, permissions: [] }]) {
      expect(render(seat)).toContain("No actor selected.");
    }
    expect(start).not.toHaveBeenCalled();
  });

  it("offers the player's own readable characters from a private profile, leaving the current selection intact", () => {
    const player = { id: "seat", userId: "user-1", user: { id: "user-1" }, campaignId: "campaign-1",
      active: true, role: "player", permissions: ["actor.read", "actor.updateOwned"],
    } as NonNullable<ComponentProps<typeof ActorPanel>["deviceSeat"]>;
    const own = { ...actors[1]!, ownerUserId: "user-1" };
    const select = vi.fn();
    const html = renderToStaticMarkup(<ActorPanel {...props()} sheetAccess="private" deviceSeat={player} canCreateToken={false}
      onPlanCharacter={vi.fn()} onShowCharacter={select} actors={[
        actors[0]!, own, { ...actors[3]!, ownerUserId: "user-1" },
        { ...own, campaignId: "other", name: "Unrelated" }, { ...own, redacted: true, name: "Hidden" } as Actor
      ]} />);
    expect(html).toContain("Private character sheet");
    expect(html).toContain("Open Sentinel 02");
    expect(html).toContain("Sentinel 04");
    expect(html).not.toMatch(/Hidden|Unrelated|Open character planner|Actor at a glance/);
    expect(select).not.toHaveBeenCalled();
  });

  it("recognizes pieces already on the map without selecting one for the token editor", () => {
    const actor = actors[0]!;
    const scene = { ...createVaultDemoSnapshot().scenes[0]!, campaignId: actor.campaignId };
    const token = tokenFixture({ sceneId: scene.id, actorId: actor.id, imageAssetId: "portrait" });
    const art = { id: "portrait", campaignId: actor.campaignId, name: "Badge", mimeType: "image/png",
      sizeBytes: 128, url: "blob:badge", createdAt: timestamp, updatedAt: timestamp };
    const header = (...tokens: Token[]) => {
      const html = renderToStaticMarkup(<ActorPanel {...props()} scene={scene} tokens={tokens}
        assets={[art]} canUpdateToken />);
      expect(html).not.toContain('aria-label="Token inspector name"');
      return html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0];
    };

    const elsewhere = { ...token, id: "away", sceneId: "other-scene" };
    const unrelated = { ...token, id: "other", actorId: actors[1]!.id };
    expect(header(elsewhere, unrelated)).toContain("No token on this map");
    const unique = header(elsewhere, token, unrelated);
    expect(unique).toContain("1 token on this map");
    expect(unique).toContain('src="blob:badge"');
    const group = header(token, { ...token, id: "second", imageAssetId: undefined });
    expect(group).toContain("2 tokens on this map");
    expect(group).not.toContain("blob:badge");
  });

  it("keeps a matching actor and token linked in the actor header", () => {
    const actor = actors[0]!;
    const token = tokenFixture({ actorId: actor.id, name: "Sentinel on the board" });
    const html = renderToStaticMarkup(<ActorPanel {...props()} actor={actor} token={token} tokens={[token]} />);
    const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0];

    expect(header).toContain(`<h2 tabindex="-1" data-character-name="${actor.id}">${actor.name}</h2>`);
    expect(header).toContain(`<span title="Linked token">${token.name}</span>`);
    expect(html).toContain('aria-label="Actor at a glance"');
    expect(html).toContain('aria-label="Actor sheet views"');
    expect(html).toContain('aria-label="Token inspector name"');
    expect(html).not.toContain("No actor linked.");
    expect(html).not.toContain("Linked actor unavailable.");
  });
});
