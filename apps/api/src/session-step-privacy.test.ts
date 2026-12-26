import { type AiProvider, type AiProviderRequest, permissionFilteredContextForProvider } from "@open-tabletop/ai-core";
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
const neverShared = /private-check|protected-check|conflicted-check|Whisper evidence|Protected text|Old private link|Imported private total|specific_players gate|specific_characters gate/;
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
  for (const visibility of ["gm_only", "public", "specific_players", "specific_characters"] as const) {
    store.state.journals.push(createTimestamped("jnl", {
      campaignId, title: visibility + " gate journal", body: visibility + " gate contents", visibility, tags: [],
      visibleToUserIds: visibility === "specific_players" ? [player] : [],
      visibleToActorIds: visibility === "specific_characters" ? ["act_valen"] : [], createdBy: gm, updatedBy: gm,
    }));
    store.state.aiMemory.push(createTimestamped("mem", {
      campaignId, visibility, status: "approved" as const, text: visibility + " gate memory", sourceIds: [],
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

  it("limits generated evidence to the journals, rolls and chat shareable with other GMs", () => {
    const { store, live } = historyFixture();
    for (const userId of [gm, player]) {
      const evidence = sessionRecapSource(store, userId, campaignId, live, undefined, undefined);
      expect(evidence).toContain("GM evidence");
      expect(evidence).toContain("hidden-check");
      expect(evidence).not.toMatch(neverShared);
    }
    const gmSource = defaultMemoryExtractionSource(store, campaignId, gm, "gm_private");
    expect(gmSource).toContain("gm_only gate journal");
    expect(gmSource).toContain("GM evidence");
    expect(gmSource).not.toMatch(neverShared);
  });

  it.each(["session recap", "campaign recap", "GM memory", "public memory"])("scopes provider input and persisted citations for %s", async (task) => {
    const { store, live } = historyFixture();
    if (task === "campaign recap") store.state.campaignSessions = [];
    store.state.scenes.push({ ...store.state.scenes[0]!, active: false, id: "scn_backstage", name: "Hidden cavern" });
    store.state.encounters.push(createTimestamped("enc", {
      campaignId, name: "Ambush plan", tokenIds: [], summary: "Hidden foes",
    }));
    const isRecap = task === "session recap" || task === "campaign recap";
    const isPublic = task === "public memory";
    const inputs: AiProviderRequest[] = [];
    const aiProvider: AiProvider = {
      id: "session-source-test", label: "Session source test",
      async *stream(input) {
        inputs.push(input);
        const citations = (input.context.sources ?? []).filter((source) => source.title === "public gate journal"
          || source.id.startsWith(isRecap ? "session-recap:" : "memory-extraction:"))
          .map(({ id, locator }) => ({ sourceId: id, locator }));
        yield { type: "message.completed", content: "A bridge was discovered.", citations };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const route = isRecap ? "session-recap" : "memory/extract";
      const body = task === "session recap" ? { sessionId: live.id } : isPublic ? { visibility: "public" } : {};
      const response = await app.inject({
        method: "POST", url: campaign + "/ai/" + route, headers: headers("test-" + route),
        payload: { ...body, expectedUpdatedAt: store.state.campaigns.find((entry) => entry.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(inputs).toHaveLength(1);
      const { context, messages } = inputs[0]!;
      const payload = JSON.stringify(permissionFilteredContextForProvider(context));
      const thread = store.state.aiThreads.find((item) => item.id === response.json().thread.id)!;
      expect(thread.sources).toEqual(context.sources);
      expect(thread.citations).toMatchObject([{ status: "verified" }, { status: "verified" }]);
      expect(thread.prompt).toContain("Everyone found a bridge.");
      expect(payload).toContain("public gate contents");
      expect(payload).toContain("public gate memory");
      expect(payload).toContain("Vault Entry");
      for (const text of [response.body, JSON.stringify({ context, messages }), JSON.stringify(thread)]) {
        expect(text).not.toMatch(neverShared);
        expect(text).not.toContain(secret);
        expect(text).not.toContain(privateNote);
        if (isPublic) expect(text).not.toMatch(/GM evidence|gm_only gate|Hidden cavern|Ambush plan|Valen Ash/);
      }
      if (isPublic) {
        expect(thread.prompt).toContain("public gate journal");
        expect(context.sources?.every((source) => source.visibility === "public")).toBe(true);
        expect(context.gmSecrets).toEqual([]);
        expect(context.actors?.some((actor) => actor.privateDataVisible)).toBe(false);
      } else {
        expect(thread.prompt).toContain("GM evidence");
        expect(payload).toContain("gm_only gate contents");
        expect(payload).toContain("gm_only gate memory");
        expect(payload).toContain("Hidden cavern");
        expect(payload).toContain("Ambush plan");
        expect(context.actors?.find((actor) => actor.id === "act_valen")?.privateDataVisible).toBe(true);
      }
    } finally {
      await app.close();
    }
  });

  it("keeps both actions within a public-only campaign policy, including when given explicit evidence", async () => {
    const { store, live } = historyFixture();
    const record = store.state.campaigns.find((item) => item.id === campaignId)!;
    record.aiPolicy = {
      enabled: true, status: "enabled", contextScopes: ["public"], revision: 1,
      providerTransmissionDisclosure: "Public campaign context only.", retentionDays: 30,
    };
    const inputs: AiProviderRequest[] = [];
    const aiProvider: AiProvider = {
      id: "public-test", label: "Public only",
      async *stream(input) {
        inputs.push(input);
        yield { type: "message.completed", content: "The crossing is open." };
      },
    };
    const app = await buildApp({ store, aiProvider });
    const post = (key: string, route: string, body: object) => app.inject({
      method: "POST", url: campaign + "/ai/" + route, headers: headers("public-policy-" + key),
      payload: { ...body, expectedUpdatedAt: record.updatedAt },
    });
    try {
      const sourceText = "The crossing is open.";
      const recap = await post("recap", "session-recap", { sessionId: live.id });
      const extraction = await post("private", "memory/extract", { sourceText });
      for (const denied of [recap, extraction]) {
        expect(denied.statusCode, denied.body).toBe(403);
        expect(denied.json().error).toBe("ai_context_scope_denied");
      }
      expect(inputs).toHaveLength(0);
      const allowed = await post("public", "memory/extract", { sourceText, visibility: "public" });
      expect(allowed.statusCode, allowed.body).toBe(200);
      expect(allowed.json().thread.prompt).toContain(sourceText);
      expect(inputs).toHaveLength(1);
      const payload = JSON.stringify(inputs[0]!.context);
      expect(payload).toContain("public gate journal");
      expect(payload).not.toMatch(neverShared);
      expect(payload).not.toContain("gm_only gate");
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
