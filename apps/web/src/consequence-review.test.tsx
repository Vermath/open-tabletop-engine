import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { actorActionConsequenceReview, actorActionPreviewRequiresInput, typedDamageConsequenceReview } from "./actor-action-review.js";
import { ConsequenceReviewDialog } from "./consequence-review.js";

describe("structured consequence review", () => {
  it("allows disclosed manual follow-up while retaining true preview blockers", () => {
    expect(actorActionPreviewRequiresInput({
      commitMode: "preview",
      manualResolutionRequired: { reason: "The GM confirms the damage in combat.", supportStatus: "manual" },
    }, { applyEffect: true, missingRequiredSaveOutcomes: false })).toBe(false);
    expect(actorActionPreviewRequiresInput({
      commitMode: "preview",
      manualResolutionRequired: { reason: "This effect is outside the supported model.", supportStatus: "unsupported" },
    }, { applyEffect: true, missingRequiredSaveOutcomes: false })).toBe(true);
    expect(actorActionPreviewRequiresInput({
      commitMode: "preview",
      pendingChoice: { reason: "Choose a damage type.", options: ["acid", "cold"] },
    }, { applyEffect: true, missingRequiredSaveOutcomes: false })).toBe(true);
    expect(actorActionPreviewRequiresInput({
      commitMode: "preview",
      weaponMastery: {
        property: "cleave",
        capability: "choice",
        status: "choice-required",
        message: "Choose a secondary target.",
        source: "SRD 5.2.1",
        sourcePage: 91,
        sourceUrl: "https://example.invalid/srd.pdf",
      },
    }, { applyEffect: true, missingRequiredSaveOutcomes: false })).toBe(true);
    expect(actorActionPreviewRequiresInput(undefined, { applyEffect: false, missingRequiredSaveOutcomes: true })).toBe(true);
  });

  it("shows the cost and remaining uses before the decision and only reports server-visible HP", () => {
    const options = { actorNames: new Map([["paladin", "Kit"]]) };
    const resolution = {
      commitMode: "preview" as const, rollId: "feature-lay-on-hands-healing",
      rolls: [{ rollId: "feature-lay-on-hands-healing", label: "Lay On Hands", targetActorId: "paladin", formula: "3" }],
      resourceConsumption: [{ label: "Lay On Hands", amount: 3, remaining: 2 }],
      actorUpdates: [{ actorId: "paladin", reason: "action-resolution" }]
    };
    const result = actorActionConsequenceReview("Kit", { resolution }, options);
    expect(result.summary).toContain("Spend 3 (2 left)");
    expect(result.boundary?.explanation).toContain("without changing HP");
    expect(result.sections.find((item) => item.id === "state")?.items[0]?.value).toBe("Update this character’s sheet");
    const effect = { type: "healing" as const, targetActorId: "paladin", amount: 3 };
    const applied = { ...options, applyEffect: true };
    const healed = actorActionConsequenceReview("Kit", { resolution: { ...resolution,
      effects: [{ ...effect, pool: "hp", before: 8, after: 10 }] } }, applied);
    expect(healed.summary).toContain("Kit · HP 8 → 10");
    expect(healed.boundary?.explanation).not.toContain("without changing HP");
    const redacted = actorActionConsequenceReview("Kit", { resolution: { ...resolution, effects: [effect] } }, applied);
    expect(redacted.summary).not.toContain("HP");
  });

  it("orders typed action consequences without presenting raw JSON", () => {
    const review = actorActionConsequenceReview("Ari", {
      rolls: [{ label: "Longsword", formula: "1d20+6", total: 19, targetActorId: "actor-orc" }],
      resolution: {
        commitMode: "preview",
        action: { label: "Longsword", kind: "action", ledger: { actionsUsed: 1, actionSurgeGrants: 0 } },
        effects: [{ type: "damage", targetActorId: "actor-orc", targetActorName: "Orc", amount: 8, damageType: "slashing", before: 15, after: 7 }],
        resourceConsumption: [{ label: "Action", amount: 1, remaining: 0 }],
        conditions: [{ actorId: "actor-orc", operation: "apply", conditionName: "Prone", reason: "Topple mastery" }]
      }
    }, { actorNames: new Map([["actor-orc", "Orc"]]), applyEffect: true });

    expect(review.sections.map((section) => section.id)).toEqual(["action", "rolls", "targets", "effects", "conditions", "resources"]);
    expect(review.sections.find((section) => section.id === "effects")?.items[0]).toMatchObject({ label: "damage - Orc", value: "8 slashing", detail: "15 to 7" });
    expect(JSON.stringify(review)).not.toContain('"actorUpdates":{"');
  });

  it("preserves scene and token context for duplicate actor names in final review", () => {
    const review = actorActionConsequenceReview("Aric", {
      rolls: [
        { label: "Cleave", formula: "1d20+5", total: 18, targetActorId: "cultist-a" },
        { label: "Cleave", formula: "1d20+5", total: 16, targetActorId: "cultist-b" }
      ],
      resolution: {
        commitMode: "preview",
        effects: [
          { type: "damage", targetActorId: "cultist-a", amount: 7, damageType: "slashing" },
          { type: "damage", targetActorId: "cultist-b", amount: 5, damageType: "slashing" }
        ]
      }
    }, { actorNames: new Map([
      ["cultist-a", "Cultist (Sanctum / token-a)"],
      ["cultist-b", "Cultist (Sanctum / token-b)"]
    ]), applyEffect: true });

    expect(review.sections.find((section) => section.id === "targets")?.items.map((item) => item.value)).toEqual([
      "Cultist (Sanctum / token-a)",
      "Cultist (Sanctum / token-b)"
    ]);
    expect(review.sections.find((section) => section.id === "effects")?.items.map((item) => item.label)).toEqual([
      "damage - Cultist (Sanctum / token-a)",
      "damage - Cultist (Sanctum / token-b)"
    ]);
  });

  it("makes missing choices and unsupported boundaries explicit and non-committable", () => {
    const review = actorActionConsequenceReview("Ari", {
      resolution: {
        commitMode: "preview",
        pendingChoice: { reason: "Choose a damage type.", options: ["acid", "cold"] },
        manualResolutionRequired: { reason: "Custom effect is outside the supported model.", supportStatus: "unsupported" }
      }
    });
    const html = renderToStaticMarkup(<ConsequenceReviewDialog request={review} onConfirm={() => undefined} onCancel={() => undefined} />);

    expect(review.boundary?.status).toBe("unsupported");
    expect(review.blockingIssues).toEqual(["Custom effect is outside the supported model.", "Choose a damage type."]);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Resolve before commit");
    expect(html).toContain("disabled");
    expect(html).toContain('aria-label="Consequence review decision"');
    expect(html).toContain("<span>Structured consequence review</span>");
    expect(html).toContain("Final confirmation - step 2 of 2");
    expect(html).toContain('role="status"><strong>Nothing has been committed yet.');
    expect(html).not.toContain("onMouseDown");
  });

  it("keeps a disclosed manual follow-up reviewable without blocking exact prepared state", () => {
    const review = actorActionConsequenceReview("Ari", {
      rolls: [{ label: "Lights", formula: "0", total: 0 }],
      resolution: {
        commitMode: "preview",
        actorUpdates: [{ actorId: "actor-ari", reason: "Start concentration" }],
        manualResolutionRequired: { reason: "Place and move the spell's lights at the table.", supportStatus: "manual" },
        warnings: ["Place and move the spell's lights at the table.", "Mind the time limit.", "Mind the time limit."]
      },
    });
    const html = renderToStaticMarkup(<ConsequenceReviewDialog request={review} onConfirm={() => undefined} onCancel={() => undefined} />);

    expect(review.boundary?.status).toBe("manual");
    expect(review.blockingIssues).toBeUndefined();
    expect(html.match(/Place and move the spell&#x27;s lights at the table\./g)).toHaveLength(1);
    expect(html.match(/Mind the time limit\./g)).toHaveLength(1);
    expect(html).toContain("No dice required");
    expect(html).not.toContain("Resolve before commit");
    expect(html).not.toContain("disabled");
  });

  it("distinguishes fixed quantities from computed zeroes", () => {
    const review = actorActionConsequenceReview("Ari", {
      rolls: [{ label: "Healing", formula: "3", total: 3 }, { label: "Damage", formula: "1d4-1", total: 0 }],
      resolution: { commitMode: "preview", action: { label: "Wand", kind: "bonusAction" } }
    });
    expect(review.sections[0]?.items[1]?.value).toBe("Bonus Action");
    expect(review.sections[1]?.items.map((item) => item.value)).toEqual(["3 (fixed)", "1d4-1 = 0"]);
  });

  it("distinguishes applied and manual Weapon Mastery outcomes without implying geometry", () => {
    const applied = actorActionConsequenceReview("Ari", {
      rolls: [{ label: "Greataxe", formula: "1d20+6", total: 18, targetActorId: "actor-ogre" }],
      resolution: {
        commitMode: "preview",
        weaponMastery: {
          property: "cleave",
          capability: "choice",
          status: "applied",
          message: "Cleave made its reviewed secondary attack.",
          source: "SRD 5.2.1",
          sourcePage: 91,
          sourceUrl: "https://example.invalid/srd.pdf",
          targetActorId: "actor-ogre",
          secondaryTargetActorId: "actor-goblin",
          geometry: { inferred: false, confirmedByUser: true, instruction: "Reviewed within reach." }
        }
      }
    }, { actorNames: new Map([["actor-ogre", "Ogre"], ["actor-goblin", "Goblin"]]), applyEffect: true });
    const manual = actorActionConsequenceReview("Ari", {
      resolution: {
        commitMode: "preview",
        weaponMastery: {
          property: "push",
          capability: "manual",
          status: "manual-step",
          message: "Move the target up to 10 feet; no token coordinates were inferred or mutated.",
          source: "SRD 5.2.1",
          sourcePage: 91,
          sourceUrl: "https://example.invalid/srd.pdf",
          targetActorId: "actor-ogre",
          geometry: { inferred: false, confirmedByUser: false, instruction: "Move straight away." }
        }
      }
    }, { applyEffect: true });

    expect(applied.sections.find((section) => section.id === "weapon-mastery")?.items[0]).toMatchObject({ label: "Cleave - Applied", detail: expect.stringContaining("geometry inferred: no; reviewed: yes") });
    expect(applied.sections.find((section) => section.id === "targets")?.items).toEqual([{ label: "Target", value: "Ogre" }, { label: "Target", value: "Goblin" }]);
    expect(manual.boundary?.status).toBe("manual");
    expect(manual.blockingIssues).toBeUndefined();
  });

  it("renders exact multi-target typed damage with source and accessible headings", () => {
    const review = typedDamageConsequenceReview({
      label: "Fireball damage",
      damageType: "fire",
      amount: 21,
      prepared: {
        status: "ready",
        blockers: [],
        batch: { targets: [
          { actorId: "one", actorName: "Goblin one", preview: { changes: [{ path: "/hp/current", operation: "replace", before: 30, after: 9 }] } },
          { actorId: "two", actorName: "Goblin two", preview: { changes: [{ path: "/hp/current", operation: "replace", before: 12, after: 0 }] } }
        ] }
      }
    });
    const html = renderToStaticMarkup(<ConsequenceReviewDialog request={review} onConfirm={() => undefined} onCancel={() => undefined} />);

    expect(html).toContain('aria-labelledby="consequence-review-title"');
    expect(html).toContain("D&amp;D 5e SRD typed-damage resolver");
    expect(html.match(/D&amp;D 5e SRD typed-damage resolver/g)).toHaveLength(1);
    expect(html).toContain("HP 30 → 9");
    expect(html).toContain("HP 12 → 0");
    expect(html).toContain("Apply damage to 2 characters");
    expect(html).toContain('<details class="operator-section"><summary>Exact changes · 2</summary>');
    expect(html).toContain("Goblin one /hp/current");
    expect(html).toContain("Goblin two /hp/current");
    expect(html).not.toContain("{&quot;");
  });

  it("keeps the base roll, save, resistance and final HP visible before expanding the changed fields", () => {
    const review = typedDamageConsequenceReview({
      label: "Dexterity save damage", damageType: "fire", amount: 21, roll: { formula: "4d6", total: 21 },
      saves: new Map([["one", { damage: 10, outcomeLabel: "Saved Dexterity 15 vs DC 14" }]]),
      prepared: { status: "ready", blockers: [], batch: { targets: [{
        actorId: "one", actorName: "Scout", preview: {
          changes: [
            { path: "/hp/current", operation: "replace", before: 10, after: 8 },
            { path: "/temporaryHitPoints/current", operation: "replace", before: 3, after: 0 },
            { path: "/deathSaves", operation: "add", after: { successes: 0, failures: 0 } }
          ],
          details: {
            amount: 10, damageType: "fire",
            effects: [{ type: "damage", targetActorId: "one", resistance: ["fire"], amount: 5 }]
          }
        }
      }] } }
    });
    expect(review.sections[0]).toMatchObject({
      label: "Base damage · 4d6 = 21 fire",
      items: [{ label: "Scout", value: "HP 10 → 8", detail: "Saved Dexterity 15 vs DC 14 · 10 fire → 5 (resistance) · Temporary HP 3 → 0" }]
    });
    expect(review.sections[1]?.collapsed).toBe(true);
    expect(review.sections[1]?.items.at(-1)?.value).toBe("Added 0 passed, 0 failed");
  });
});
