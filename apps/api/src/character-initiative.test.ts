import { createTimestamped, type Actor, type Combat, type DiceRoll, type Token } from "@open-tabletop/core";
import { dnd5eSrdCharacterTemplate } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { DND_CHARACTER_REVIEW_DATA_KEY, dndCharacterReviewFingerprint } from "./dnd-character-review.js";
import { verifyDiceRollRecord } from "./fair-dice.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const base = "/api/v1/campaigns/camp_demo";
const character = (tokenId: string) => ({ tokenId, initiativeMode: "character" });
const manual = { tokenId: "tok_valen", initiativeMode: "manual", initiative: 17 };
let app: Awaited<ReturnType<typeof buildApp>>;
afterEach(async () => { await app?.close(); });

async function table() {
  const store = new MemoryStateStore();
  const state = store.state;
  const campaign = state.campaigns.find((row) => row.id === "camp_demo")!;
  const token = state.tokens.find((row) => row.id === manual.tokenId)!;
  function link(name: string, type: string, data: Actor["data"], flags: Partial<Token> = {}) {
    const actor: Actor = createTimestamped("act", {
      id: "act_" + name, campaignId: campaign.id, systemId: "dnd-5e-srd", ownerUserId: gm,
      name, type, data, permissions: {}
    });
    state.actors.push(actor);
    state.tokens.push({ ...token, id: name, name, actorId: actor.id, ...flags });
    return actor;
  }
  const rogue = link("Scout", "character", { ...dnd5eSrdCharacterTemplate("rogue")!.data, level: 5, proficiencyBonus: 3 });
  rogue.ownerUserId = player;
  const barbarian = link("Hunter", "character", {
    class: "Barbarian", level: 7, features: ["Feral Instinct"], attributes: { dexterity: 14 }
  }, { hidden: true });
  link("Sentry", "npc", { attributes: { dexterity: 12 } }, { hidden: true });
  link("Shade", "monster", { attributes: { dexterity: 16 } }, { layer: "gm", hidden: false });
  state.tokens.push({ ...token, id: "empty", actorId: undefined }, { ...token, id: "other", actorId: "act_generic_demo" });
  app = await buildApp({ store });
  const revision = campaign.updatedAt;
  const start = (key: string, participants: object[], user = gm, expectedUpdatedAt = revision) => app.inject({
    method: "POST", url: base + "/combats/start", headers: { "x-user-id": user, "idempotency-key": "initiative-" + key },
    payload: { sceneId: token.sceneId, expectedUpdatedAt, participants }
  });
  const unchanged = () => {
    expect(campaign.updatedAt).toBe(revision);
    expect(state.combats).toEqual([]);
    expect(state.rolls).toEqual([]);
    expect(state.chat).toEqual([]);
    expect(state.auditLogs.some((log) => log.action.startsWith("combat."))).toBe(false);
  };
  return { state, campaign, rogue, barbarian, start, unchanged };
}

async function checkPlayerView(visibleRoll?: string) {
  for (const url of [base + "/combats", base + "/rolls", "/api/v1/chat/messages?campaignId=camp_demo"]) {
    const read = await app.inject({ method: "GET", url, headers: { "x-user-id": player } });
    expect(read.statusCode).toBe(200);
    expect(read.body).not.toMatch(/Hunter|Sentry|Shade/);
    if (visibleRoll) expect(read.body).toContain(visibleRoll);
    if (url.endsWith("/combats")) expect(read.body).toContain(manual.tokenId);
  }
}

describe("GM character initiative", () => {
  it("rolls Alert and Feral Instinct alongside NPCs and a manual PC exactly once", async () => {
    const { state, start, rogue, barbarian } = await table();
    const participants = [
      { ...character("Scout"), surprised: true }, character("Hunter"), manual, { tokenId: "Sentry", initiativeMode: "server" }
    ];
    const started = await start("mixed", participants);
    expect(started.statusCode, started.body.slice(0, 240)).toBe(200);
    const { combat, rolls, chatMessages } = started.json();
    expect(rolls).toHaveLength(3);
    expect(rolls).toEqual(expect.arrayContaining([
      expect.objectContaining({ actorId: rogue.id, formula: "2d20kl1+6", visibility: "public" }),
      expect.objectContaining({ actorId: barbarian.id, formula: "2d20kh1+2", visibility: "gm_only" }),
      expect.objectContaining({ actorId: "act_Sentry", formula: "1d20+1", visibility: "gm_only" })
    ]));
    expect(combat.combatants).toContainEqual(expect.objectContaining({ tokenId: manual.tokenId, initiative: 17 }));
    for (const roll of rolls as DiceRoll[]) {
      expect(verifyDiceRollRecord(roll).verified).toBe(true);
      expect(combat.combatants).toContainEqual(expect.objectContaining({ actorId: roll.actorId, initiative: roll.total }));
      expect(chatMessages).toContainEqual(expect.objectContaining({ rollId: roll.id, visibility: roll.visibility }));
    }
    const replay = await start("mixed", participants);
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(started.json());
    expect(state.rolls).toHaveLength(3);
    expect(state.chat).toHaveLength(3);
    expect(state.combats).toHaveLength(1);
    await checkPlayerView(rogue.name);
  });

  it("keeps hidden and GM-layer NPCs private on start and reroll, leaving player initiative intact", async () => {
    const { start } = await table();
    const started = await start("hidden", [manual, ...["Shade", "Sentry"].map((tokenId) => ({ tokenId, initiativeMode: "server" }))]);
    expect(started.statusCode, started.body.slice(0, 240)).toBe(200);
    const combat: Combat = started.json().combat;
    const reroll = await app.inject({
      method: "POST", url: "/api/v1/combats/" + combat.id + "/initiative/roll-npcs",
      headers: { "x-user-id": gm, "idempotency-key": "hidden-reroll" }, payload: { expectedUpdatedAt: combat.updatedAt }
    });
    expect(reroll.statusCode, reroll.body.slice(0, 240)).toBe(200);
    for (const { combat, rolls, chatMessages } of [started.json(), reroll.json()]) {
      expect(rolls.map((roll: DiceRoll) => roll.actorId).sort()).toEqual(["act_Sentry", "act_Shade"]);
      expect(combat.combatants).toContainEqual(expect.objectContaining({ tokenId: manual.tokenId, initiative: 17 }));
      for (const roll of rolls as DiceRoll[]) {
        expect(roll.visibility).toBe("gm_only");
        expect(chatMessages).toContainEqual(expect.objectContaining({ rollId: roll.id, visibility: "gm_only" }));
        expect(combat.combatants).toContainEqual(expect.objectContaining({ actorId: roll.actorId, hidden: true }));
      }
    }
    await checkPlayerView();
  });

  it("keeps initiative chat local to the GM when players may be on different floors", async () => {
    const { state, start } = await table();
    const token = state.tokens.find((row) => row.id === "Scout")!;
    state.scenes.find((row) => row.id === token.sceneId)!.levels = { links: [] };
    const response = await start("floor", [character(token.id)]);
    expect(response.statusCode).toBe(200);
    const { rolls, chatMessages, combat } = response.json();
    expect(rolls).toMatchObject([{ visibility: "gm_only" }]);
    expect(chatMessages).toMatchObject([{ visibility: "gm_only", rollId: rolls[0].id }]);
    expect(combat.combatants[0].hidden).not.toBe(true);
    for (const url of [base + "/rolls", "/api/v1/chat/messages?campaignId=camp_demo"]) {
      const read = await app.inject({ method: "GET", url, headers: { "x-user-id": player } });
      expect(read.statusCode).toBe(200);
      expect(read.body).not.toContain(rolls[0].id);
    }
  });

  it("rejects an invalid second participant, conflicting manual value or stale revision without partial writes", async () => {
    const { start, unchanged, state } = await table();
    const invalid = ["Sentry", "Shade", "empty", "other"].map(character);
    for (const row of [...invalid, { ...character("Hunter"), initiative: 0 }]) {
      const rejected = await start("invalid-" + row.tokenId, [character("Scout"), row]);
      expect(rejected.statusCode, row.tokenId).toBe(400);
      unchanged();
    }
    const stale = await start("stale", [character("Scout")], gm, "2020-01-01T00:00:00.000Z");
    expect(stale.statusCode).toBe(409);
    unchanged();
    const token = state.tokens.find((row) => row.id === "Scout")!;
    const reviewed = { ...character(token.id), expectedTokenUpdatedAt: token.updatedAt };
    token.actorId = "act_Hunter";
    token.updatedAt = new Date(Date.parse(token.updatedAt) + 1).toISOString();
    const relink = await start("relink", [manual, reviewed]);
    expect(relink.statusCode).toBe(409);
    expect(relink.json().message).toMatch(/token changed/i);
    unchanged();
  });

  it("does not let a player opt into character rolls even with extra management and sheet access", async () => {
    const { start, unchanged, state, campaign } = await table();
    expect((await start("owner", [character("Scout")], player)).statusCode).toBe(403);
    state.permissionGrants.push(createTimestamped("grant", {
      campaignId: campaign.id, subjectType: "user" as const, subjectId: player, permissions: ["combat.manage", "actor.readPrivate"]
    }));
    expect((await start("delegated", [character("Scout")], player)).statusCode).toBe(403);
    unchanged();
  });

  it("requires current approval and cancels Feral Instinct advantage when surprised", async () => {
    const { start, unchanged, campaign, barbarian } = await table();
    campaign.characterReviewPolicy = { mode: "required", updatedAt: campaign.updatedAt, updatedByUserId: gm };
    const participants = [{ ...character("Hunter"), surprised: true }];
    const denied = await start("unapproved", participants);
    expect(denied.statusCode).toBe(409);
    expect(denied.json()).toMatchObject({ code: "character_approval_required", actorId: barbarian.id });
    unchanged();
    barbarian.data[DND_CHARACTER_REVIEW_DATA_KEY] = {
      version: 1, id: "approved", status: "approved", validation: {}, fingerprint: dndCharacterReviewFingerprint(barbarian, [])
    };
    const approved = await start("approved", participants);
    expect(approved.statusCode, approved.body.slice(0, 240)).toBe(200);
    expect(approved.json().rolls).toMatchObject([{ actorId: barbarian.id, formula: "1d20+2" }]);
  });
});
