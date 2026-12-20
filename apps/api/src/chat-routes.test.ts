import { createTimestamped, type ChatMessage, type PermissionGrant } from "@open-tabletop/core";
import { expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

it("filters workspace chat by campaign, grants and message audience before pagination", async () => {
  const store = new MemoryStateStore();
  const { state } = store;
  const campaign = state.campaigns.find(({ id }) => id === "camp_demo")!;
  const player = "usr_demo_player";
  state.campaigns.push(
    { ...campaign, id: "readable" },
    { ...campaign, id: "expired" },
    { ...campaign, id: "elsewhere", organizationId: "other_workspace" }
  );
  for (const campaignId of ["readable", "expired", "elsewhere"]) {
    state.permissionGrants.push(createTimestamped("grant", {
      subjectType: "user", subjectId: player, campaignId, permissions: ["chat.read"],
      expiresAt: campaignId === "expired" ? "2001-01-01T00:00:00Z" : undefined
    } satisfies Omit<PermissionGrant, "id" | "createdAt" | "updatedAt">));
  }
  const line = (campaignId: string, body: string, visibility: ChatMessage["visibility"] = "public"): ChatMessage =>
    createTimestamped("msg", {
      campaignId, userId: campaign.ownerUserId, type: "plain" as const, body, visibility, recipientUserIds: []
    });
  const ordinary = Array.from({ length: 60 }, (_, i) => line(campaign.id, String(i)));
  state.chat = [
    line("elsewhere", "outside workspace"), line("expired", "old grant"),
    line(campaign.id, "private note", "gm_only"), line("readable", "watch", "whisper"),
    line("readable", "via grant"), ...ordinary
  ];

  const app = await buildApp({ store });
  const membershipLookups = vi.spyOn(state.members, "find");
  try {
    const result = await app.inject({
      method: "GET", url: "/api/v1/chat/messages?limit=2", headers: { "x-user-id": player }
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json()).toMatchObject({
      items: [{ body: "via grant" }, { body: "0" }], pagination: { totalCount: ordinary.length + 1 }
    });
    expect(membershipLookups.mock.calls.length).toBeLessThan(ordinary.length);
  } finally {
    membershipLookups.mockRestore();
    await app.close();
  }
});
