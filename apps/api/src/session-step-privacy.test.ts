import type { AiProvider } from "@open-tabletop/ai-core";
import {
  createTimestamped, type CampaignSession, type CampaignSessionStep, type ChatMessage, type DiceRoll,
  type PartyRollChoice, type PartyRollRequest, type PermissionGrant,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { defaultMemoryExtractionSource, localSessionRecap, sessionRecapSource } from "./session-recap.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const campaign = "/api/v1/campaigns/" + campaignId;
const rolls = campaign + "/party-roll-requests";
const headers = (key: string, userId = gm) => ({ "x-user-id": userId, "idempotency-key": key });
const secret = "The west guard can be bribed.";
const privateNote = "The guard will flee at sunset.";
const request = "Check the gate for tracks.";
const session = (runSteps: CampaignSessionStep[]): CampaignSession => createTimestamped("cses", {
  campaignId, title: "The west gate", number: 1, startedAt: "2035-01-01T00:00:00.000Z", status: "live" as const,
  agenda: "", notes: "", sceneIds: [], encounterIds: [], createdBy: gm, updatedBy: gm, runSteps,
});

function historyFixture() {
  const store = new MemoryStateStore();
  const seat = store.state.members.find((member) => member.userId === player)!;
  seat.role = "assistant_gm";
  const live = session([{ id: "gate", title: "Inspect the gate", kind: "note", note: secret, recapNote: privateNote }]);
  store.state.campaignSessions.push(live);
  const at = "2035-01-01T00:05:00.000Z";
  const roll = (id: string, total: number, visibility: DiceRoll["visibility"]): DiceRoll => createTimestamped("roll", {
    id, campaignId, userId: gm, total, visibility, formula: "1d20", label: id, terms: [], createdAt: at, updatedAt: at,
  });
  const message = (body: string, visibility: ChatMessage["visibility"], rollId?: string): ChatMessage => createTimestamped("msg", {
    campaignId, body, userId: gm, type: "plain" as const, visibility, recipientUserIds: [], rollId, createdAt: at, updatedAt: at,
  });
  for (const visibility of ["gm_only", "public", "specific_players"] as const) {
    store.state.journals.push(createTimestamped("jnl", {
      campaignId, title: visibility + " gate journal", body: "Notes", visibility, tags: [],
      visibleToUserIds: visibility === "specific_players" ? [player] : [], visibleToActorIds: [], createdBy: gm, updatedBy: gm,
    }));
  }
  store.state.rolls.push(
    roll("public-check", 8, "public"), roll("hidden-check", 17, "gm_only"), roll("private-check", 18, "whisper"),
    { ...roll("protected-check", 19, "public"), requiresChatModeration: true }, roll("conflicted-check", 20, "public"),
  );
  store.state.chat.push(
    message("Everyone found a bridge.", "public", "public-check"), message("GM evidence", "gm_only", "hidden-check"),
    message("Whisper evidence", "whisper", "private-check"), message("Protected text", "public", "protected-check"),
    message("Old private link", "whisper", "conflicted-check"), message("Imported private total", "public", "conflicted-check"),
  );
  store.save();
  return { store, live };
}

describe("session action audiences", () => {
  it("rechecks access before replaying a manager's start receipt to a delegated scene operator", async () => {
    const store = new MemoryStateStore();
    const access: PermissionGrant = createTimestamped("grant", {
      campaignId, subjectType: "user", subjectId: player, permissions: ["campaign.update", "scene.activate"],
    });
    store.state.permissionGrants.push(access);
    const plan = session([{ id: "gate", kind: "note", title: "Inspect the gate", note: secret }]);
    plan.status = "planned";
    delete plan.startedAt;
    store.state.campaignSessions.push(plan);
    store.save();
    const app = await buildApp({ store });
    try {
      const path = "/api/v1/campaign-sessions/" + plan.id;
      const expectedUpdatedAt = plan.updatedAt;
      const start = () => app.inject({
        method: "POST", url: path + "/start", headers: headers("delegate", player), payload: { expectedUpdatedAt },
      });
      const first = await start();
      expect(first.statusCode, first.body).toBe(200);
      expect(first.body).toContain(secret);
      const replay = await start();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).toContain(secret);
      access.permissions = ["scene.activate"];
      store.save();
      const delegated = await start();
      expect(delegated.statusCode).toBe(409);
      expect(delegated.body).not.toContain(secret);
      const read = await app.inject({ method: "GET", url: path, headers: headers("read", player) });
      expect(read.statusCode).toBe(403);
      expect(read.body).not.toContain(secret);
    } finally {
      await app.close();
    }
  });

  it("keeps hidden and privately linked results out of the public local recap, timeline and highlights", () => {
    const { store, live } = historyFixture();
    const { playerRecap, timelineEvents } = localSessionRecap(store, gm, campaignId, live);
    expect(playerRecap).toContain("1 visible rolls were recorded; the highest total was 8.");
    expect(timelineEvents.map((event) => event.text)).toEqual(["Everyone found a bridge."]);
    expect(playerRecap).not.toMatch(/private|protected|GM evidence|Whisper evidence/i);
  });

  it("shares only authorized session evidence across persisted AI recaps and memory extraction", async () => {
    const { store, live } = historyFixture();
    const neverShared = /private-check|protected-check|conflicted-check|Whisper evidence|Protected text|Old private link|Imported private total/;
    for (const userId of [gm, player]) {
      const evidence = sessionRecapSource(store, userId, campaignId, live, undefined, undefined);
      expect(evidence).toContain("GM evidence");
      expect(evidence).toContain("hidden-check");
      expect(evidence).not.toMatch(neverShared);
    }
    const gmSource = defaultMemoryExtractionSource(store, campaignId, gm, "gm_private");
    expect(gmSource).toContain("gm_only gate journal");
    expect(gmSource).toContain("GM evidence");
    expect(gmSource).not.toContain("specific_players gate journal");
    expect(gmSource).not.toMatch(neverShared);
    const aiProvider: AiProvider = {
      id: "session-source-test", label: "Session source test",
      async *stream() { yield { type: "message.completed", content: "A bridge was discovered." }; },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      for (const [route, body] of [
        ["session-recap", { sessionId: live.id }], ["memory/extract", { visibility: "public" }],
      ] as const) {
        const response = await app.inject({
          method: "POST", url: campaign + "/ai/" + route, headers: headers("test-" + route),
          payload: { ...body, expectedUpdatedAt: store.state.campaigns.find((entry) => entry.id === campaignId)!.updatedAt },
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json().thread.prompt).toContain("Everyone found a bridge.");
        expect(response.body).not.toMatch(neverShared);
        expect(response.body).not.toContain(secret);
        expect(response.body).not.toContain(privateNote);
        if (route === "memory/extract") {
          expect(response.json().thread.prompt).toContain("public gate journal");
          expect(response.json().thread.prompt).not.toMatch(/GM evidence|gm_only gate journal|specific_players gate journal/);
        }
      }
    } finally {
      await app.close();
    }
  });

  it("rechecks a planned roll's recipient before sending and never sends the private cue", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const choices = async () => {
        const result = await app.inject({ method: "GET", url: rolls + "/choices", headers: headers("choices") });
        expect(result.statusCode, result.body).toBe(200);
        const { actorId, recipientVersion } = result.json<PartyRollChoice[]>().find((entry) => entry.actorId === "act_valen")!;
        return { actorId, recipientVersion };
      };
      const recipient = await choices();
      const step = {
        id: "tracks", title: "Secret inspection", kind: "roll", note: secret, recapNote: privateNote,
        rollId: "skill-perception", recipients: [recipient], instruction: request, dc: 13,
      } satisfies CampaignSessionStep;
      const created = await app.inject({ method: "POST", url: campaign + "/sessions", headers: headers("plan"), payload: { runSteps: [step] } });
      expect(created.statusCode, created.body).toBe(200);
      const plan = created.json<CampaignSession>();
      const started = await app.inject({
        method: "POST", url: "/api/v1/campaign-sessions/" + plan.id + "/start", headers: headers("start"),
        payload: { expectedUpdatedAt: plan.updatedAt },
      });
      expect(started.statusCode, started.body).toBe(200);
      expect(started.json().runSteps).toEqual([step]);
      expect(store.state.partyRollRequests).toHaveLength(0);

      const seat = store.state.members.find((entry) => entry.userId === player && entry.campaignId === campaignId)!;
      seat.id = "replacement-seat";
      store.save();
      const send = (expected: typeof recipient, userId = gm) => app.inject({
        method: "POST", url: rolls, headers: headers("send", userId), payload: {
          rollId: step.rollId, actorIds: [expected.actorId], expectedRecipients: [expected], instruction: step.instruction,
          challenge: { dc: step.dc, audience: "gm_only", rule: "half" },
        },
      });
      expect((await send(recipient)).statusCode).toBe(409);
      const reviewed = await choices();
      expect(reviewed.recipientVersion).not.toBe(recipient.recipientVersion);
      expect((await send(reviewed, player)).statusCode).toBe(403);
      expect(store.state.partyRollRequests).toHaveLength(0);
      const accepted = await send(reviewed);
      expect(accepted.statusCode, accepted.body).toBe(201);
      expect((await send(reviewed)).json()).toEqual(accepted.json());
      expect(store.state.partyRollRequests).toHaveLength(1);
      const snapshot = await app.inject({ method: "GET", url: campaign + "/snapshot", headers: headers("seat", player) });
      expect(snapshot.statusCode).toBe(200);
      const requests = snapshot.json<{ partyRollRequests: PartyRollRequest[] }>().partyRollRequests;
      expect(requests).toMatchObject([{ id: accepted.json().id, instruction: request }]);
      expect(requests[0]).not.toHaveProperty("challenge");
      for (const hidden of [step.title, secret, privateNote, reviewed.recipientVersion, recipient.recipientVersion]) {
        expect(snapshot.body).not.toContain(hidden);
      }
    } finally {
      await app.close();
    }
  });
});
