import type { TableRule, TableRuleEvent, TableRulePrompt, TableRules } from "@open-tabletop/api-contracts";
import type { Scene } from "@open-tabletop/core";
import { renderToStaticMarkup as html } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import { ruleDraftKey, validDeviceRuleDraft } from "./table-rule-device.js";
import { currentRules } from "./table-rules-action.js";
import { TableRuleEditor } from "./table-rules-editor.js";
import { RuleHistoryEntry, TableRulesPanel } from "./table-rules-panel.js";
import { RuleDecision, TableRulePreview } from "./table-rules-preview.js";
import { chooseTrigger, mapTrigger, ruleActivity, ruleDraft, ruleEditVersion, ruleProblem, type RuleSources } from "./table-rules-state.js";
import { TableToolsPanel } from "./table-tools-panel.js";
import type { ReceivedTableTools } from "./table-tools-state.js";

const now = "2026-12-17T23:30:00.000Z";
const campaignId = "campaign";
const scene = {
  id: "old", campaignId, active: false, name: "Prior", walls: [{ id: "arch", kind: "door", x1: 10, x2: 50, y1: 5, y2: 5 }],
  foregroundTiles: [{ id: "ridge", label: "Watch post", x: 10, y: 5 }],
} as Scene;
const sources: RuleSources = {
  scenes: [scene, { ...scene, id: "live", active: true, walls: [] }],
  clocks: [{ id: "time", campaignId, label: "Alarm", createdAt: now, updatedAt: now, segments: 4, filled: 2, color: "sky" }],
};
const rule: TableRule = {
  id: "one", name: "The skyship", mode: "review", armed: false, repeat: true,
  trigger: { kind: "area", sceneId: "live", tileId: "ridge" },
  effects: { notice: "Secret <landing>", narration: "A bell", sound: "bell" },
  preview: { key: "preview", when: "Player enters the watch post", shared: ["Post “A bell” in public chat", "Play bell at half volume"] },
};
const prompt: TableRulePrompt = { id: "decide", ruleId: rule.id, occurredAt: now, reason: "Mira entered" };
const event: TableRuleEvent = {
  id: "event", at: now, ruleId: rule.id, name: rule.name, status: "ran", notice: rule.effects.notice,
  reason: "Mira entered", detail: "GM confirmed",
};
const board: TableRules = { campaignId, paused: false, updatedAt: now, rules: [rule], history: [], pending: [] };
const tools: ReceivedTableTools = {
  campaignId, updatedAt: now, serverNow: now, receivedAt: 1, pauseRequestedAt: null, clocks: [], poll: null,
  recentPolls: [], schedules: [], readyCheck: null, timer: null,
};
const controls = { busy: false, stopped: false, send: () => {}, back: () => {}, edit: () => {} };
const common = { board, scenes: sources.scenes, onRefresh: async () => {} };

describe("table rule drafts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects saved authorization fields and accepts incomplete editor fields", () => {
    const draft = { ...ruleDraft(rule), sourceVersion: null };
    expect(validDeviceRuleDraft(draft)).toBe(true);
    expect(validDeviceRuleDraft({ ...draft, name: "", effects: {}, trigger: { kind: "round", round: 0 } })).toBe(true);
    for (const change of [{ ...rule }, { armed: true }, { previewKey: "old" }, { action: "arm" },
      { trigger: { ...rule.trigger, action: "arm" } }, { effects: { sound: "unknown" } }, { trigger: null },
      { effects: { notice: Array(610).fill("x").join("") } }, { mode: "enabled" }, { effects: [] }]) {
      expect(validDeviceRuleDraft({ ...draft, ...change })).toBe(false);
    }
    expect(ruleDraft(draft)).not.toHaveProperty("sourceVersion");
  });

  it("reopens only for the same GM and blocks a saved edit when a trigger now needs review", () => {
    const seat: CampaignMemberInfo = {
      id: "a-seat", role: "gm", active: true, userId: "gm", user: { id: "gm", displayName: "GM" },
      permissions: ["campaign.read", "campaign.update", "scene.read", "scene.update", "token.read", "token.reveal", "combat.manage"],
      campaignId, createdAt: now, updatedAt: now,
    };
    const key = (who: CampaignMemberInfo) => ruleDraftKey(who, campaignId, "gm", rule.id, rule.name);
    const draftKey = key(seat)!;
    expect(draftKey).toBeTruthy();
    expect(key({ ...seat, campaignId: "away" })).toBeUndefined();
    expect(key({ ...seat, permissions: seat.permissions.filter((right) => right !== "token.reveal") })).toBeUndefined();
    expect(key({ ...seat, role: "player" })).toBeUndefined();
    expect(key({ ...seat, id: "next" })).not.toBe(draftKey);
    expect(ruleDraftKey(seat, campaignId, "gm", undefined, "Last orders")).not.toBe(ruleDraftKey(seat, campaignId, "gm", undefined, ""));
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    const sourceVersion = ruleEditVersion(rule, board);
    writeLocalDraft(draftKey, { ...ruleDraft(rule), sourceVersion, name: "Unsent scene" });
    const save = vi.fn();
    const render = (version: string) => html(<TableRuleEditor initial={rule} draftKey={draftKey} version={version}
      sources={sources} editing stale={false} {...controls} save={save} />);
    const restored = render(sourceVersion);
    expect(restored).toContain("Unsent scene");
    expect(restored).toContain("Draft restored from this device");
    expect(restored).not.toMatch(/type="submit"[^>]*disabled/);
    const stale = render(ruleEditVersion(rule, { ...board, pending: [prompt] }));
    expect(stale).toContain("Review saved rule");
    expect(stale).toContain("Discard draft");
    expect(stale).toMatch(/type="submit"[^>]*disabled/);
    expect(save).not.toHaveBeenCalled();
  });

  it("chooses only eligible scene features and prioritizes the live scene", () => {
    expect(chooseTrigger("door", sources)).toEqual({ kind: "door", wallId: "arch", sceneId: "old" });
    expect(chooseTrigger("area", sources)).toEqual(rule.trigger);
    expect(chooseTrigger("scene", sources)).toEqual({ kind: "scene", sceneId: "live" });
    expect(chooseTrigger("clock", sources)).toEqual({ kind: "clock", clockId: "time" });
    expect(chooseTrigger("manual", sources)).toEqual({ kind: "manual" });
    expect(chooseTrigger("round", sources)).toEqual({ kind: "round", round: 3 });
    expect(mapTrigger("door", sources.scenes[1])).toMatchObject({ sceneId: "live", wallId: "" });
  });

  it("submits only authored fields, clearing empty effects and automatic mode for manual runs", () => {
    const draft = ruleDraft({ ...rule, name: "  Ship  ", mode: "automatic", trigger: { kind: "manual" },
      effects: { notice: "  Ready ", narration: " ", clockId: "" } });
    expect(draft).toEqual({ name: "Ship", mode: "review", trigger: { kind: "manual" }, repeat: true, effects: { notice: "Ready" } });
    expect(ruleProblem(draft, sources)).toBeUndefined();
    expect(ruleProblem({ ...draft, effects: { narration: "  /gm hidden" } }, sources)).toContain("Slash");
    expect(ruleProblem({ ...draft, effects: {} }, sources)).toContain("reminder");
  });

  it("refuses missing links, invalid rounds and a clock advancing itself", () => {
    expect(ruleProblem(rule, sources)).toBeUndefined();
    expect(ruleProblem(rule, { ...sources, scenes: [] })).toContain("scene");
    expect(ruleProblem({ ...rule, trigger: mapTrigger("area", { ...scene, foregroundTiles: [] }) }, sources)).toContain("foreground");
    expect(ruleProblem({ ...rule, trigger: mapTrigger("door", sources.scenes[1]) }, sources)).toContain("door");
    expect(ruleProblem({ ...rule, trigger: { kind: "clock", clockId: "gone" } }, sources)).toContain("clock");
    expect(ruleProblem({ ...rule, effects: { clockId: "time" }, trigger: chooseTrigger("clock", sources) }, sources)).toContain("different clock");
    expect(ruleProblem({ ...rule, trigger: { kind: "round", round: 1000 } }, sources)).toContain("999");
  });

  it("detects an intervening activation, edit or pending decision without rejecting unrelated history", () => {
    const original = ruleEditVersion(rule, board);
    expect(ruleEditVersion(rule, { ...board, history: [event] })).toBe(original);
    expect(ruleEditVersion({ ...rule, armed: true }, board)).not.toBe(original);
    expect(ruleEditVersion({ ...rule, preview: { ...rule.preview, key: "new" } }, board)).not.toBe(original);
    expect(ruleEditVersion(rule, { ...board, pending: [prompt] })).not.toBe(original);
    const stale = html(<TableRuleEditor initial={rule} sources={sources} editing stale {...controls} save={() => {}} />);
    expect(stale).toContain("This rule changed elsewhere");
    expect(stale).toMatch(/type="submit"[^>]*disabled/);
    expect(stale).toContain("GM reminder");
    expect(stale).toContain("Public chat");
  });
});

describe("private rule controls", () => {
  it("prioritizes a safety signal, conceals the GM count from other seats and ignores cross-campaign results", () => {
    const context = { ...common, board: { ...board, pending: [prompt] } };
    const props = { tools, members: [], currentUserId: "gm", canManage: true, ruleContext: context, onUpdate: () => {} };
    const launch = html(<TableToolsPanel {...props} />);
    expect(launch).toContain("Review 1");
    expect(launch).not.toContain(rule.name);
    expect(html(<TableToolsPanel {...props} canManage={false} />)).not.toContain("Review 1");
    expect(html(<TableToolsPanel {...props} tools={{ ...tools, campaignId: "other" }} />)).not.toContain("Review 1");
    const paused = html(<TableToolsPanel {...props} tools={{ ...tools, pauseRequestedAt: now }} />);
    expect(paused).toContain("Pause requested");
    expect(paused).not.toContain("Review 1");
  });

  it("keeps automatic activation disabled before explicit consent and separates audiences in the preview", () => {
    const automatic = html(<TableRulePreview {...controls} rule={{ ...rule, mode: "automatic" }} />);
    expect(automatic).toContain("Activation preview");
    expect(automatic).toContain("GMs only");
    expect(automatic).toContain("Secret &lt;landing&gt;");
    expect(automatic).toContain("Everyone");
    expect(automatic).toContain("in public chat");
    expect(automatic).toContain("Allow this rule to run automatically");
    expect(automatic).toMatch(/class="primary-button"[^>]*disabled/);
    expect(automatic).not.toContain("Run now");
    const manual = html(<TableRulePreview {...controls} rule={{ ...rule, armed: true, trigger: { kind: "manual" } }} />);
    expect(manual).toContain("Run now");
    expect(manual).not.toContain("Allow this rule");
  });

  it("keeps skip available while blocking approval during a pause or stale trigger", () => {
    for (const view of [html(<RuleDecision {...controls} rule={rule} prompt={prompt} stopped />),
      html(<RuleDecision {...controls} rule={rule} prompt={{ ...prompt, problem: "Moved away" }} />)]) {
      expect(view).toContain("Mira entered");
      expect(view).toContain("Approve and run");
      expect(view).toMatch(/class="primary-button"[^>]*disabled/);
      expect(view).not.toMatch(/class="ghost-button"[^>]*disabled/);
    }
    const paused = html(<TableRulesPanel {...common} board={{ ...board, paused: true }} clocks={sources.clocks}
      active userId="gm" safetyPause={false} />);
    expect(paused).toContain("Resume rules");
    expect(paused).toContain("Triggers during a pause are skipped");
    expect(paused).toContain("The skyship");
  });

  it("surfaces only new activity and displays the private reason for a blocked run", () => {
    const pending = { ...board, pending: [prompt] };
    expect(ruleActivity(board, pending)).toEqual({ id: prompt.id, title: "Review · The skyship", detail: prompt.reason });
    expect(ruleActivity(pending, pending)).toBeUndefined();
    expect(ruleActivity(board, { ...pending, campaignId: "other" })).toBeUndefined();
    expect(ruleActivity(pending, { ...board, history: [event] })).toMatchObject({ detail: rule.effects.notice });
    const blocked = { ...event, status: "blocked" as const, detail: "Clock full", notice: undefined };
    expect(ruleActivity(board, { ...board, history: [blocked] })).toMatchObject({ detail: "Clock full" });
    const row = html(<RuleHistoryEntry event={blocked} />);
    expect(row).toContain("Blocked");
    expect(row).toContain("Clock full");
    expect(row).toContain("Mira entered");
  });

  it("prefers newer socket state and lets a fresh GET update linked previews at the same revision", () => {
    const result = { ...board, pending: [prompt] };
    expect(currentRules(board, { source: board, result })).toBe(result);
    const refreshed = { ...board };
    expect(currentRules(refreshed, { source: board, result })).toBe(refreshed);
    expect(currentRules(board, { source: board, result: { ...result, campaignId: "other" } })).toBe(board);
    const newer = { ...board, updatedAt: "2026-12-17T23:30:06.000Z" };
    expect(currentRules(newer, { source: board, result })).toBe(newer);
    expect(currentRules(board, { source: board, result: newer })).toBe(newer);
  });
});
