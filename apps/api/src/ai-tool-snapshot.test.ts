import { seedState } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { aiToolStateSnapshot } from "./ai-tool-snapshot.js";

it("copies a stable campaign view without traversing unrelated ledgers or credentials", () => {
  const state = seedState();
  const campaignId = state.campaigns[0]!.id;
  const userId = state.members[0]!.userId;
  const user = state.users.find((user) => user.id === userId)!;
  user.passwordHash = "private";
  user.mfa = { totpSecret: "private", totpEnabledAt: user.createdAt, recoveryCodeHashes: ["private", "private"] };
  state.members.push({ ...state.members[0]!, campaignId: "elsewhere" });
  state.users.push({ ...user, id: "other" });
  state.scenes.push({ ...state.scenes[0]!, id: "remote", campaignId: "elsewhere" });
  state.tokens.push({ ...state.tokens[0]!, id: "offstage", sceneId: "remote" });
  Object.defineProperty(state, "auditLogs", { get: () => { throw new Error("unexpected access"); } });
  const snapshot = aiToolStateSnapshot(state, campaignId, userId);
  expect(snapshot.members.some((member) => member.campaignId === "elsewhere")).toBe(true);
  expect(snapshot.users.some((user) => user.id === "other")).toBe(false);
  expect(snapshot.scenes.some((scene) => scene.id === "remote")).toBe(false);
  expect(snapshot.tokens.some((token) => token.id === "offstage")).toBe(false);
  expect(JSON.stringify(snapshot.users)).not.toContain("private");
  expect(snapshot.users.find((user) => user.id === userId)?.mfa?.recoveryCodeHashes).toHaveLength(2);
  state.scenes[0]!.name = "Later";
  expect(snapshot.scenes[0]!.name).not.toBe("Later");
  expect(Object.isFrozen(snapshot.scenes[0])).toBe(true);
  expect(Object.isFrozen(state.scenes[0])).toBe(false);
});
