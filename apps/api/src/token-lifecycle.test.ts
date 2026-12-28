import { createTimestamped, type Token } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";
import { AI_EDIT_SCENE_FOLDER } from "./ai-scene-drafts.js";

const headers = (key: string) => ({ "x-user-id": "usr_demo_gm", "idempotency-key": key });

function fixture() {
  const store = new MemoryStateStore();
  const base = store.state.tokens.find((token) => token.id === "tok_valen")!;
  const target = store.state.scenes.find((row) => row.id === base.sceneId)!;
  const layer = { ...target, id: "edit", active: false, folder: AI_EDIT_SCENE_FOLDER, metadata: { targetSceneId: target.id } };
  const source = { ...base, id: "source", sceneId: layer.id, x: 180 };
  const copied = { ...base, id: "copied", metadata: { aiEditSourceSceneId: layer.id, aiEditSourceTokenId: source.id } };
  const obsolete = { ...copied, id: "obsolete", metadata: { aiEditSourceSceneId: layer.id, aiEditSourceTokenId: "previous" } };
  store.state.scenes.push(layer);
  store.state.tokens.push(source, copied, obsolete);
  const combat = createTimestamped("cmb", {
    campaignId: target.campaignId, active: true, turnIndex: 1, round: 2,
    combatants: [obsolete, copied, base].map(({ id }) => ({ id, tokenId: id, name: id, initiative: 1, defeated: false })),
  });
  store.state.combats = [combat, { ...combat, id: "unrelated", campaignId: "other", turnIndex: 0, combatants: [] }];
  return { store, target, layer, source, copied, obsolete, combat };
}

it("keeps same-actor placements in combat on layer reapply and detaches discarded participants", async () => {
  const { store, layer, target, source, copied, obsolete } = fixture();
  const app = await buildApp({ store });
  const stamps = (tokens: Token[]) => Object.fromEntries(tokens.map((token) => [token.id, token.updatedAt]));
  try {
    const response = await app.inject({ method: "POST", url: "/api/v1/scenes/edit/ai-edits/apply-to-target",
      headers: headers("reapply-layer"), payload: {
        expectedUpdatedAt: layer.updatedAt, expectedTargetUpdatedAt: target.updatedAt,
        expectedSourceTokenUpdatedAt: stamps([source]), expectedTargetTokenUpdatedAt: stamps([copied, obsolete]),
      } });
    expect(response.statusCode, response.body.slice(0, 145)).toBe(200);
    expect(store.state.tokens.find((row) => row.id === copied.id)?.x).toBe(180);
    expect(store.state.tokens.some((row) => row.id === obsolete.id)).toBe(false);
    const [updated, other] = store.state.combats;
    expect(updated!.combatants[updated!.turnIndex]!.tokenId).toBe(copied.id);
    expect(updated!.combatants).toHaveLength(2);
    expect(other!.id).toBe("unrelated");
  } finally { await app.close(); }
});

it.each(["tokens", "scenes"])("retains the correct turn on DELETE /%s", async (resource) => {
  const { store, layer, obsolete, copied, source } = fixture();
  if (resource === "scenes") store.state.combats[0]!.combatants[0]!.tokenId = source.id;
  const row = resource === "scenes" ? layer : obsolete;
  const app = await buildApp({ store });
  try {
    const response = await app.inject({ method: "DELETE", headers: headers("delete-" + resource),
      url: `/api/v1/${resource}/${row.id}?expectedUpdatedAt=${encodeURIComponent(row.updatedAt)}` });
    expect(response.statusCode, response.body.slice(0, 145)).toBe(200);
    const [updated, other] = store.state.combats;
    expect(updated!.combatants[updated!.turnIndex]!.tokenId).toBe(copied.id);
    expect(other!.id).toBe("unrelated");
  } finally { await app.close(); }
});

it("rejects missing or foreign actors when creating a token", async () => {
  const { store, target } = fixture();
  store.state.actors.push({ ...store.state.actors[0]!, id: "another", campaignId: "other" });
  const app = await buildApp({ store });
  try {
    for (const actorId of ["another", "missing"]) {
      const result = await app.inject({ method: "POST", url: `/api/v1/scenes/${target.id}/tokens`,
        headers: headers("token-create-" + actorId), payload: { name: "New", actorId, expectedUpdatedAt: target.updatedAt } });
      expect(result.statusCode).toBe(400);
      expect(result.body).toContain("actor in this campaign");
      expect(store.state.tokens.some((row) => row.actorId === actorId)).toBe(false);
    }
  } finally { await app.close(); }
});
