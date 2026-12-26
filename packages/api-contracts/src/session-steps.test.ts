import { describe, expect, it } from "vitest";
import type { CampaignSessionStep } from "./domain-types.js";
import { campaignSchemas } from "./schemas-campaign.js";
import { runStepLimits as limits, validRunSteps } from "./session-steps.js";

const recipient = { actorId: "actor", recipientVersion: "0123456789abcdef".repeat(4) };
const cue = { id: "opening", title: "Listen at the gate", kind: "note" } as const;
const roll = { ...cue, kind: "roll", rollId: "skill-perception", recipients: [recipient] } as const;

describe("private session plan contract", () => {
  it("accepts every action, including unlinked cues and empty plans", () => {
    const steps: CampaignSessionStep[] = [
      cue,
      { id: "map", title: "Map", kind: "scene", targetId: "scene" },
      { id: "fight", title: "Encounter", kind: "encounter" },
      { id: "share", title: "Letter", kind: "handout", targetId: "letter" },
      { id: "check", title: "Search", kind: "roll", rollId: "skill-investigation", dc: 1, recipients: [] },
      { id: "reward", title: "Treasure", kind: "rewards" },
      { id: "end", title: "Closing", kind: "recap" },
    ];
    expect(validRunSteps(steps)).toBe(true);
    expect(validRunSteps([])).toBe(true);
    expect(validRunSteps([{ ...roll, recipients: undefined }])).toBe(true);
    for (const schema of [campaignSchemas.CampaignSession, campaignSchemas.CampaignSessionWriteRequest, campaignSchemas.CampaignSessionMutationRequest]) {
      expect(schema.properties.runSteps).toMatchObject({ maxItems: limits.count, items: { $ref: "#/components/schemas/CampaignSessionStep" } });
    }
  });

  it("enforces list size and unique identifiers across different actions", () => {
    const full = Array.from({ length: limits.count }, (_, index) => ({ ...cue, id: String(index) }));
    expect(validRunSteps(full)).toBe(true);
    expect(validRunSteps([...full, cue])).toBe(false);
    expect(validRunSteps([cue, roll])).toBe(false);
    for (const invalid of [null, undefined, {}, [null], [[cue]], [true], [1], ["note"]]) {
      expect(validRunSteps(invalid)).toBe(false);
    }
  });

  it("keeps text and reference limits inclusive", () => {
    for (const [key, limit] of Object.entries({
      title: limits.title, note: limits.note, recapNote: limits.recapNote,
      instruction: limits.instruction, id: limits.id, rollId: limits.id, targetId: limits.id,
    })) {
      const base = key === "targetId" ? { ...cue, kind: "scene" } : roll;
      const maximum = "a".repeat(limit);
      expect(validRunSteps([{ ...base, [key]: maximum }]), key).toBe(true);
      expect(validRunSteps([{ ...base, [key]: maximum + "x" }]), key).toBe(false);
      expect(validRunSteps([{ ...base, [key]: 1 }]), key).toBe(false);
    }
    for (const value of ["", " ", " id", "id "]) {
      expect(validRunSteps([{ ...cue, id: value }])).toBe(false);
      expect(validRunSteps([{ ...roll, rollId: value }])).toBe(false);
      expect(validRunSteps([{ ...cue, kind: "handout", targetId: value }])).toBe(false);
    }
  });

  it("requires one exact reviewed identity per selected actor", () => {
    const recipients = Array.from({ length: limits.recipients }, (_, i) => ({ ...recipient, actorId: String(i) }));
    expect(validRunSteps([{ ...roll, recipients, dc: 100 }])).toBe(true);
    for (const invalid of [
      [...recipients, recipient], null, {}, [null], [recipient, { ...recipient, recipientVersion: "a".repeat(64) }],
      [{ ...recipient, actorId: "" }], [{ ...recipient, actorId: "a".repeat(limits.id + 1) }],
      [{ ...recipient, playerName: "Name" }], [{ actorId: "actor" }],
      ...["a".repeat(63), "a".repeat(65), "A".repeat(64), "x".repeat(64)].map((recipientVersion) => [{ ...recipient, recipientVersion }]),
    ]) {
      expect(validRunSteps([{ ...roll, recipients: invalid }])).toBe(false);
    }
  });

  it("keeps unfinished draft fields recoverable while rejecting them on writes and imports", () => {
    for (const step of [{ ...cue, title: "" }, { ...cue, title: "  " }, ...[0, 3.5, 101].map((dc) => ({ ...roll, dc }))]) {
      expect(validRunSteps([step], { draft: true })).toBe(true);
      expect(validRunSteps([step])).toBe(false);
    }
    for (const step of [
      ...[null, "1", NaN, Infinity].map((dc) => ({ ...roll, dc })),
      { ...cue, targetId: "scene" }, { ...cue, kind: "send" }, { ...cue, instruction: "private" },
      { ...cue, kind: "handout", recipients: [recipient] }, { ...roll, targetId: "actor" },
      { ...roll, audience: "recipients" }, { ...roll, command: "roll" },
    ]) {
      expect(validRunSteps([step], { draft: true })).toBe(false);
      expect(validRunSteps([step])).toBe(false);
    }
  });
});
