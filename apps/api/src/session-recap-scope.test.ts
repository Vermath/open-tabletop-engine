import type { AiProvider } from "@open-tabletop/ai-core";
import { createTimestamped, type CampaignSession, type ChatMessage, type Combat, type DiceRoll } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const localFallbackProvider: AiProvider = {
  id: "unavailable-ai-provider",
  label: "Local structured fallback",
  async *stream() {}
};

describe("session recap scope", () => {
  it("uses the latest session that entered play, keeping explicit selections and rejecting unstarted plans", async () => {
    const store = new MemoryStateStore();
    const campaignId = "camp_demo";
    const gm = "usr_demo_gm";
    const add = (number: number, status: CampaignSession["status"]) => {
      const day = `2035-01-0${number}`;
      const at = day + "T10:00:00.000Z";
      const session = createTimestamped("cses", {
        campaignId, status, number, title: `Session ${number}`, agenda: "", notes: "",
        sceneIds: [], encounterIds: [], createdBy: gm, updatedBy: gm, createdAt: at,
        ...(status !== "planned" && { startedAt: at }),
        ...(status === "completed" && { endedAt: day + "T12:00:00.000Z" }),
      }) satisfies CampaignSession;
      store.state.campaignSessions.push(session);
      store.save();
      return session.id;
    };
    const planned = add(3, "planned");
    const app = await buildApp({ store, aiProvider: localFallbackProvider });
    const recap = (key: string, sessionId?: string) => app.inject({
      method: "POST", url: "/api/v1/campaigns/" + campaignId + "/ai/session-recap",
      headers: { "x-user-id": gm, "idempotency-key": key },
      payload: { sessionId, expectedUpdatedAt: store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt },
    });
    try {
      expect((await recap("plans-only")).statusCode).toBe(409);
      const completed = add(1, "completed");
      const last = await recap("latest-completed");
      expect(last.statusCode, last.body).toBe(200);
      expect(last.json().session.id).toBe(completed);
      const live = add(2, "live");
      const current = await recap("latest-live");
      expect(current.statusCode, current.body).toBe(200);
      expect(current.json().session.id).toBe(live);
      expect((await recap("explicit-completed", completed)).json().session.id).toBe(completed);
      expect((await recap("explicit-planned", planned)).statusCode).toBe(409);
      expect((await recap("explicit-unknown", "missing")).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("omits private instructions from the recap response for an assistant GM", async () => {
    const store = new MemoryStateStore();
    const campaignId = "camp_demo";
    const member = store.state.members.find((row) => row.campaignId === campaignId && row.userId === "usr_demo_player")!;
    member.role = "assistant_gm";
    const session = createTimestamped("cses", {
      campaignId, status: "live" as const, number: 1, title: "First Bell", agenda: "", notes: "",
      runSteps: [{ id: "bell", title: "Private bell cue", kind: "note" as const, note: "Hidden final trap" }],
      startedAt: new Date().toISOString(), sceneIds: [], encounterIds: [], createdBy: "usr_demo_gm", updatedBy: "usr_demo_gm",
    });
    store.state.campaignSessions.push(session);
    store.save();
    const app = await buildApp({ store, aiProvider: localFallbackProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/session-recap",
        headers: { "x-user-id": member.userId, "idempotency-key": "recap-private-steps" },
        payload: { sessionId: session.id, expectedUpdatedAt: store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().session).toMatchObject({ id: session.id });
      expect(response.body).not.toContain("runSteps");
      expect(response.body).not.toContain("Hidden final trap");
      expect(store.state.campaignSessions[0]?.runSteps?.[0]?.note).toBe("Hidden final trap");
    } finally {
      await app.close();
    }
  });

  it("bounds fallback evidence to the selected session and its linked encounters", async () => {
    const store = new MemoryStateStore();
    const session = createTimestamped("cses", {
      id: "cses-recap-one",
      campaignId: "camp_demo",
      status: "completed" as const,
      title: "First Bell",
      number: 1,
      agenda: "Clear the market",
      notes: "The first bell was secured.",
      startedAt: "2035-01-01T10:00:00.000Z",
      endedAt: "2035-01-01T12:00:00.000Z",
      sceneIds: [],
      encounterIds: ["encounter-first-bell"],
      createdBy: "usr_demo_gm",
      updatedBy: "usr_demo_gm",
      createdAt: "2035-01-01T09:00:00.000Z",
      updatedAt: "2035-01-01T12:00:00.000Z"
    }) satisfies CampaignSession;
    store.state.campaignSessions.push(session);
    store.state.chat.push(
      chat("msg-first-bell", "First-session-only highlight", "2035-01-01T10:30:00.000Z"),
      chat("msg-later-session", "Later-session content must stay out", "2035-01-01T13:30:00.000Z")
    );
    store.state.rolls.push(
      roll("roll-first-bell", 17, "2035-01-01T10:45:00.000Z"),
      roll("roll-later-session", 99, "2035-01-01T13:45:00.000Z")
    );
    store.state.combats.push(
      combat("combat-first-bell", "encounter-first-bell", "2035-01-01T10:15:00.000Z", "2035-01-01T11:15:00.000Z"),
      combat("combat-unlinked-same-window", "encounter-secret-side-fight", "2035-01-01T10:20:00.000Z", "2035-01-01T11:20:00.000Z"),
      combat("combat-later-session", "encounter-first-bell", "2035-01-01T13:15:00.000Z", "2035-01-01T14:15:00.000Z")
    );
    const app = await buildApp({ store, aiProvider: localFallbackProvider });

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/ai/session-recap",
        headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "session-recap-scope-one" },
        payload: {
          sessionId: session.id,
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt
        }
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ fallbackUsed: true, session: { id: session.id } });
      const recap = response.json().recap as { playerRecap: string; gmRecap: string; timelineEvents: Array<{ text: string }> };
      expect(recap.playerRecap).toContain("1 visible rolls were recorded; the highest total was 17.");
      expect(recap.playerRecap).toContain("1 combat reached round 2.");
      expect(recap.playerRecap).toContain("First-session-only highlight");
      expect(recap.playerRecap).not.toContain("Later-session content must stay out");
      expect(recap.gmRecap).toContain("1 public chat messages, 1 visible rolls, and 1 combat records");
      expect(recap.timelineEvents).toEqual([{ text: "First-session-only highlight", visibility: "public", confidence: 1 }]);

      const prompt = response.json().thread.prompt as string;
      expect(prompt).toContain("First-session-only highlight");
      expect(prompt).toContain("combat-first-bell");
      expect(prompt).not.toContain("Later-session content must stay out");
      expect(prompt).not.toContain("combat-unlinked-same-window");
      expect(prompt).not.toContain("combat-later-session");
      const source = response.json().thread.sources.find((candidate: { id: string }) => candidate.id === `session-recap:${session.id}`);
      expect(source).toMatchObject({ locator: `campaign-session:${session.id}`, visibility: "gm_private" });
    } finally {
      await app.close();
    }
  });
});

function chat(id: string, body: string, at: string): ChatMessage {
  return createTimestamped("msg", {
    id,
    campaignId: "camp_demo",
    userId: "usr_demo_player",
    type: "plain" as const,
    body,
    visibility: "public" as const,
    recipientUserIds: [],
    createdAt: at,
    updatedAt: at
  });
}

function roll(id: string, total: number, at: string): DiceRoll {
  return createTimestamped("roll", {
    id,
    campaignId: "camp_demo",
    userId: "usr_demo_player",
    formula: "1d20",
    label: "Session check",
    visibility: "public" as const,
    terms: [],
    total,
    createdAt: at,
    updatedAt: at
  });
}

function combat(id: string, encounterId: string, createdAt: string, updatedAt: string): Combat {
  return createTimestamped("cmb", {
    id,
    campaignId: "camp_demo",
    encounterId,
    active: false,
    round: 2,
    turnIndex: 0,
    combatants: [],
    createdAt,
    updatedAt
  });
}
