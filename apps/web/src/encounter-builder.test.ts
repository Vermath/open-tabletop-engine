import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Actor, Encounter, Scene, Token } from "@open-tabletop/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { loadLocale } from "./i18n.js";
import { builderDraftKey } from "./builder-device-draft.js";
import { ENCOUNTER_CATALOG_WINDOW_SIZE, EncounterBuilderDialog, ThreatStepper, encounterCatalogWindow, encounterPartyEligibility, encounterPartyReadinessLabel, encounterSearchAnchorId, sameEncounterContent } from "./encounter-builder.js";
import { availableEncounterChoices, validEncounterDraft } from "./encounter-draft.js";
import { defaultFormation, planEncounterStaging, prepareEncounterCombatants } from "./encounter-staging.js";

const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8");
const combatPanelSource = readFileSync(resolve(__dirname, "combat-panel.tsx"), "utf8");
const builderPath = resolve(__dirname, "encounter-builder.tsx");
const builderSource = existsSync(builderPath) ? readFileSync(builderPath, "utf8") : "";
const stylesSource = readFileSync(resolve(__dirname, "styles.css"), "utf8");

function actor(input: Pick<Actor, "id" | "name"> & Partial<Actor>): Actor {
  const { id, name, ...rest } = input;
  return {
    id,
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    type: "character",
    name,
    data: {},
    permissions: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest
  };
}

describe("encounter builder", () => {
  it("scopes new compositions to the seat with combat authority, campaign and exact system", () => {
    const seat = { id: "seat", userId: "gm", user: { id: "gm" }, createdAt: "today", active: true, role: "gm",
      campaignId: "camp", permissions: ["combat.manage", "campaign.read"] } as CampaignMemberInfo;
    const options = { kind: "encounter-builder" as const, seat, campaignId: "camp", systemId: "dnd-5e-srd", canSave: true };
    const key = builderDraftKey(options);
    expect(key).toContain("otte:draft:encounter-builder:v1:camp:gm:seat:gm:today:dnd-5e-srd");
    expect(builderDraftKey({ ...options, systemId: "generic-fantasy" })).not.toBe(key);
    expect(builderDraftKey({ ...options, campaignId: "other" })).toBeUndefined();
    expect(builderDraftKey({ ...options, seat: undefined })).toBeUndefined();
    expect(builderDraftKey({ ...options, canSave: false })).toBeUndefined();
    expect(builderDraftKey({ ...options, seat: { ...seat, permissions: ["campaign.read"] } })).toBeUndefined();
    expect(builderDraftKey({ ...options, seat: { ...seat, active: false } })).toBeUndefined();
    expect(builderDraftKey({ ...options, seat: { ...seat, id: "renewed" } })).not.toBe(key);
  });

  it("rejects duplicate, unsupported, linked and malformed selections and keeps the original order on review", () => {
    const input = { name: "Patrol", partyActorIds: ["a"], threats: [{ id: "guard", count: 2 }, { id: "archer", count: 1 }] };
    expect(validEncounterDraft(input)).toBe(true);
    expect(availableEncounterChoices(input, ["a"], [{ id: "archer" }, { id: "guard" }]).keep).toEqual(input);
    for (const patch of [
      { name: "a".repeat(201) }, { encounterId: "saved" }, { sceneId: "secret" }, { pendingCampaignRevision: "bad" },
      { partyActorIds: ["a", "a"] }, { partyActorIds: [], threats: Array.from({ length: 101 }, (_, i) => ({ id: "s" + i, count: 1 })) },
      { threats: [...input.threats, input.threats[0]] }, { threats: [{ id: "guard", count: 2, url: "https://foo" }] },
      { threats: [{ id: "guard", count: 100 }] }, { threats: [{ id: "guard", count: 1.5 }] },
      { threats: [{ id: "file:///tmp/guard", count: 1 }] }, { threats: [null] },
    ]) expect(validEncounterDraft({ ...input, ...patch })).toBe(false);
  });

  it("distinguishes token placement refreshes from edits to a saved plan", () => {
    const before = { id: "entry", name: "Gate", partyActorIds: ["a"], threats: [{ id: "guard", count: 2 }] } as Encounter;
    expect(sameEncounterContent(before, { ...before, updatedAt: "later", tokenIds: ["placement"] })).toBe(true);
    for (const patch of [{ name: "New gate" }, { summary: "Changed" }, { partyActorIds: ["b"] }, { threats: [{ id: "guard", count: 3 }] }]) {
      expect(sameEncounterContent(before, { ...before, ...patch })).toBe(false);
    }
  });

  it("keeps the threat increment control named before and after the first add", () => {
    const callbacks = { onDecrease() {}, onIncrease() {} };
    expect(renderToStaticMarkup(createElement(ThreatStepper, { threatName: "Goblin", context: "catalog", count: 0, ...callbacks }))).toContain('aria-label="Add Goblin from threat catalog"');
    expect(renderToStaticMarkup(createElement(ThreatStepper, { threatName: "Goblin", context: "catalog", count: 1, ...callbacks }))).toContain('aria-label="Increase Goblin count in threat catalog"');
    expect(renderToStaticMarkup(createElement(ThreatStepper, { threatName: "Goblin", context: "composition", count: 1, ...callbacks }))).toContain('aria-label="Increase Goblin count in encounter composition"');
    expect(renderToStaticMarkup(createElement(ThreatStepper, { threatName: "Ogre", context: "catalog", count: 1, ...callbacks }))).toContain('aria-label="Increase Ogre count in threat catalog"');
  });

  it("provides a stable exact-record focus target", () => {
    expect(encounterSearchAnchorId("enc/one")).toBe("campaign-search-encounter-enc%2Fone");
  });
  it("loads threats and debounces encounter planning through the existing system routes", () => {
    expect(builderSource).toContain("function EncounterBuilderDialog");
    expect(builderSource).toContain("encounter-threats");
    expect(builderSource).toContain("encounter-plan");
    expect(builderSource).toContain("window.setTimeout");
    expect(builderSource).toContain("partyActorIds");
  });

  it("lets GMs compose, save, and place the encounter through one batch contract", () => {
    expect(builderSource).toContain("Save encounter");
    expect(builderSource).toContain("Place monsters on scene");
    expect(builderSource).toContain("createEncounter: true");
    expect(appSource).toContain("applyEncounterToSnapshot");
    expect(appSource).toContain("spawnEncounterThreatTokens");
    expect(appSource).toContain("encounter-monster-placements");
  });

  it("builds deterministic actor names and token geometry for the whole batch", () => {
    const scene: Scene = {
      id: "scn_demo",
      campaignId: "camp_demo",
      name: "Demo",
      width: 1000,
      height: 800,
      gridType: "square",
      gridSize: 50,
      active: true,
      sortOrder: 0,
      fog: [],
      walls: [],
      lights: [],
      annotations: [],
      metadata: {},
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const plan = planEncounterStaging(scene, {
      id: "enc", name: "Watch", campaignId: scene.campaignId, systemId: "dnd-5e-srd", summary: "", tokenIds: [],
      updatedAt: scene.updatedAt, createdAt: scene.createdAt, threats: [{ id: "goblin", count: 2 }, { id: "ogre", count: 1 }],
    }, [], [], new Map([["goblin", "Goblin"], ["ogre", "Ogre"]]), defaultFormation);
    expect(plan.input.placements).toEqual([
      { threatId: "goblin", name: "Goblin 1", x: 450, y: 350, width: 50, height: 50, layer: "player", disposition: "hostile" },
      { threatId: "goblin", name: "Goblin 2", x: 500, y: 350, width: 50, height: 50, layer: "player", disposition: "hostile" },
      { threatId: "ogre", name: "Ogre", x: 450, y: 400, width: 50, height: 50, layer: "player", disposition: "hostile" },
    ]);
  });

  it("rewires the existing planning surfaces to open the modal", () => {
    expect(appSource).toContain("setEncounterBuilderOpen(true)");
    expect(appSource).toContain("EncounterBuilderDialog");
    expect(combatPanelSource).toContain("Plan encounter");
    expect(combatPanelSource).toContain("onPlanEncounter");
    expect(stylesSource).toContain(".modal-dialog.encounter-builder");
    expect(stylesSource).toContain(".encounter-difficulty.deadly");
  });

  it("only includes character actors from the encounter campaign and rules system", () => {
    const eligible = actor({ id: "act_dnd", name: "D&D Hero" });
    const otherSystem = actor({ id: "act_generic", name: "Valen", systemId: "generic-fantasy" });
    const nonCharacter = actor({ id: "act_ally", name: "Helpful NPC", type: "npc" });
    const otherCampaign = actor({ id: "act_elsewhere", name: "Visiting Hero", campaignId: "camp_other" });

    expect(encounterPartyEligibility([eligible, otherSystem, nonCharacter, otherCampaign], "camp_demo", "dnd-5e-srd")).toEqual({
      eligibleActors: [eligible],
      excludedActors: [otherSystem, nonCharacter, otherCampaign]
    });
  });

  it("distinguishes the selected party from only the characters still missing tokens", async () => {
    try {
      expect(encounterPartyReadinessLabel(0, 0)).toBe("");
      expect(encounterPartyReadinessLabel(1, 0)).toBe("The selected character is on the scene.");
      expect(encounterPartyReadinessLabel(4, 0)).toBe("All 4 selected characters are on the scene.");
      expect(encounterPartyReadinessLabel(4, 1)).toContain("1 selected character needs");
      expect(encounterPartyReadinessLabel(4, 2)).toContain("2 selected characters need");
      await loadLocale("es");
      expect(encounterPartyReadinessLabel(1, 0)).toBe("El personaje seleccionado está en la escena.");
      expect(encounterPartyReadinessLabel(4, 0)).toContain("Los 4 personajes seleccionados están");
      expect(encounterPartyReadinessLabel(4, 1)).toContain("1 personaje seleccionado necesita");
      expect(encounterPartyReadinessLabel(4, 2)).toContain("2 personajes seleccionados necesitan");
    } finally { await loadLocale("en"); }
  });

  it("names each excluded ruleset and counts saved threats in both languages", async () => {
    const partyActors = [
      actor({ id: "alice", name: "Alice", systemId: "generic-fantasy" }),
      actor({ id: "bob", name: "Bob", systemId: "moon-rules" }),
    ];
    const savedEncounters = [0, 1, 3].map((count): Encounter => ({
      id: "enc-" + count, name: "Watch " + count, campaignId: "camp_demo", systemId: "dnd-5e-srd",
      createdAt: "today", updatedAt: "today", summary: "", tokenIds: [], threats: count ? [{ id: "guard", count }] : [],
    }));
    const render = () => renderToStaticMarkup(createElement(EncounterBuilderDialog, {
      campaignId: "camp_demo", campaignUpdatedAt: "today", systemId: "dnd-5e-srd",
      systems: [{ id: "moon-rules", name: "Moonlight II" }], partyActors, actors: partyActors, sceneTokens: [], savedEncounters,
      canSave: false, canSpawn: false, canLaunch: false, onClose() {}, onEncounterSaved() {}, onEncounterDeleted() {},
      async onRefreshSharedState() {}, pendingPlacement() { return undefined; }, async onSpawnThreats() {},
      async onPlacePartyActor() {}, async onLaunchThreats() {}, onStatus() {},
    }));
    try {
      for (const language of ["en", "es"] as const) {
        await loadLocale(language);
        const html = render();
        const labels = language === "en"
          ? ["Alice (Generic Fantasy)", "0 threats ·", "1 threat ·", "3 threats ·"]
          : ["Alice (Fantasía genérica)", "0 amenazas ·", "1 amenaza ·", "3 amenazas ·"];
        for (const label of [...labels, "Bob (Moonlight II)", "D&amp;D 5.5e SRD"]) expect(html).toContain(label);
        expect(html).not.toMatch(/generic-fantasy|moon-rules|dnd-5e-srd/);
      }
    } finally { await loadLocale("en"); }
  });

  it("explains why actors from another rules system are omitted", () => {
    expect(builderSource).toContain("not included. Encounter math only uses character actors created for");
    expect(builderSource).toContain("Difficulty preview uses the system baseline until you create or import a compatible character.");
    expect(stylesSource).toContain(".encounter-party .encounter-party-exclusion");
  });

  it("keeps large party rosters operable above the encounter footer", () => {
    expect(builderSource).toContain(">Select all</button>");
    expect(builderSource).toContain(">Clear party</button>");
    expect(builderSource).toContain("setPartyActorIds(new Set())");
    expect(builderSource).toContain('className="encounter-party-roster"');
    expect(stylesSource).toContain(".encounter-party-roster");
    expect(stylesSource).toContain("scroll-padding-bottom: 4.5rem");
  });

  it("keeps mounted threat rows bounded for a full-size catalog", () => {
    const fullCatalog = Array.from({ length: 10_000 }, (_, index) => `threat-${index}`);
    const first = encounterCatalogWindow(fullCatalog, 0);
    const middle = encounterCatalogWindow(fullCatalog, 127);
    const last = encounterCatalogWindow(fullCatalog, Number.MAX_SAFE_INTEGER);

    expect(first.items).toHaveLength(ENCOUNTER_CATALOG_WINDOW_SIZE);
    expect(middle.items).toHaveLength(ENCOUNTER_CATALOG_WINDOW_SIZE);
    expect(last.items.length).toBeLessThanOrEqual(ENCOUNTER_CATALOG_WINDOW_SIZE);
    expect(last.end).toBe(fullCatalog.length);
    expect(builderSource).toContain("renderedThreats.map");
    expect(builderSource).toContain("data-catalog-window-size={ENCOUNTER_CATALOG_WINDOW_SIZE}");
  });
});


describe("launching an encounter with previously placed monsters", () => {
  const threats = [{ id: "animated-armor", count: 2 }];
  const existing = { id: "token-one", actorId: "actor-one", sceneId: "vault", x: 0, y: 0, width: 50, height: 50, layer: "player", disposition: "hostile" } as Token;
  const actors = [actor({ id: "actor-one", name: "Sentry", type: "monster", data: { monster: { threatId: "animated-armor" } } })];
  const plan = planEncounterStaging({ id: "vault", campaignId: "camp_demo", width: 600, height: 500, gridSize: 50, walls: [] } as unknown as Scene, {
    id: "enc", name: "Watch", campaignId: "camp_demo", systemId: "dnd-5e-srd", summary: "", tokenIds: [existing.id],
    updatedAt: "2026-01-01", createdAt: "2026-01-01", threats,
  }, [existing], actors, new Map([["animated-armor", "Sentry"]]), defaultFormation);

  it("discards the roster when the scene changes while the remaining monster is being placed", async () => {
    let scene = "vault";
    let finish!: (tokens: Token[]) => void;
    const result = prepareEncounterCombatants(plan,
      () => {
        expect(plan.input.placements).toMatchObject([{ threatId: "animated-armor" }]);
        return new Promise((resolve) => { finish = resolve; });
      }, () => scene === "vault");
    scene = "another-scene";
    finish([{ ...existing, id: "token-two" }]);
    expect(await result).toBeUndefined();
  });

  it("requires the full roster when placement returns no new monsters", async () => {
    await expect(prepareEncounterCombatants(plan, async () => [], () => true)).rejects.toThrow("placement was incomplete");
  });
});
