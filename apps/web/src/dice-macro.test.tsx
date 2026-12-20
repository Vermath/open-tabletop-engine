import type { Actor, ChatMessage, DiceRoll } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "./api.js";
import { DiceMacroEditor } from "./dice-macro-editor.js";
import { DiceMacroReview } from "./dice-macro-review.js";
import {
  currentPersonalMacro, macroPalette, macroPin, macroReference, macroSeat, macroVisibility, normalizeMacro, personalMacroKey,
  personalLibrary, prepareMacroRoll, readPersonalMacros, repairPersonalLibrary, repeatableRoll, updatePersonalMacros, type MacroEntry,
} from "./dice-macro-state.js";
import { readHotbar, validHotbarFormula } from "./personal-hotbar-state.js";
import { loadOutbox, storeOutbox } from "./table-outbox-store.js";

const updatedAt = "2026-10-14T12:00:00.000Z";
const macro: MacroEntry = {
  scope: "campaign", id: "mac", name: "Hidden reaction", formula: "1d20+@str-mod+@ask.bonus", visibility: "gm_only", updatedAt,
};
const actor = {
  id: "actor", campaignId: "c", name: "Rook", ownerUserId: "p", permissions: {}, updatedAt,
  data: { attributes: { strength: 16 }, skills: { acrobatics: 4 }, privateNotes: "Secret detail" },
} as unknown as Actor;
const inputs = [{ name: "bonus", value: -1 }];
function storage() {
  const memory = new Map<string, string>();
  const value = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, data: string) => memory.set(key, data),
  };
  vi.stubGlobal("localStorage", value);
  vi.stubGlobal("window", { localStorage: value });
  vi.stubGlobal("sessionStorage", value);
  return memory;
}
afterEach(() => vi.unstubAllGlobals());

describe("macro availability", () => {
  it("requires live membership in this campaign and account, filtering out inaccessible records", () => {
    const current = {
      session: { user: { id: "p" } }, membershipScope: { campaignId: "c", userId: "p", sessionEpoch: 4 },
      members: [{ userId: "p", user: { id: "p" }, campaignId: "c", active: true, permissions: ["actor.read", "actor.updateOwned", "dice.roll"] }],
      actors: [actor, { ...actor, id: "someone", ownerUserId: "gm" }, { ...actor, campaignId: "gone" }],
      diceMacros: [{ ...macro, campaignId: "c" }, { ...macro, id: "shared", campaignId: "c", visibility: "public" },
        { ...macro, campaignId: "gone", visibility: "public" }],
    } as unknown as Snapshot;
    const seat = () => macroSeat(current, "c", "p", 4);
    expect(seat()?.actors).toEqual([actor]);
    expect(seat()?.entries.map((item) => item.id)).toEqual(["shared"]);
    expect(macroSeat(current, "c", "p", 9)).toBeUndefined();
    expect(macroSeat(current, "c", "other", 4)).toBeUndefined();
    expect(macroSeat(current, "other", "p", 4)).toBeUndefined();
    current.members[0]!.permissions.push("campaign.update");
    expect(seat()?.entries).toHaveLength(2);
    current.members[0]!.active = false;
    expect(seat()).toBeUndefined();
    current.members[0]!.active = true;
    current.members[0]!.permissions = ["campaign.update"];
    expect(seat()).toBeUndefined();
  });

  it("keeps names separate from formulas in palette commands and pins", () => {
    const device = { ...macro, scope: "device" as const };
    const commands = macroPalette([macro, device]);
    expect(commands.map((row) => row.id)).toEqual(["macros", "macro:campaign:mac", "macro:device:mac"]);
    expect(commands[1]?.hint).toContain("GM only");
    expect(macroPin(device)).toEqual({ kind: "macro", macroId: "mac", privateOnly: true, personal: true });
    const key = "hotbar:";
    const slots = storage();
    slots.set(key + 0, JSON.stringify(macroPin(macro)));
    slots.set(key + 1, JSON.stringify({ ...macroPin(device), privateOnly: "false" }));
    slots.set(key + 2, JSON.stringify({ ...macroPin(macro), personal: false }));
    expect(readHotbar(key).slice(0, 3)).toEqual([macroPin(macro), undefined, undefined]);
    expect(validHotbarFormula("d20+@str-mod+@ask.bonus")).toBe(true);
    for (const invalid of ["@notes.hidden", "/r /gmroll 1d20", "/gmroll /r d6", "@ask.bonus.extra"]) {
      expect(validHotbarFormula(invalid)).toBe(false);
    }
  });

  it("scopes personal entries to the server, user and campaign, with revision checks on edits", () => {
    const data = storage();
    const key = personalMacroKey("server-a", "c", "p");
    const saved = updatePersonalMacros(key, undefined, macro)[0]!;
    expect(saved.scope).toBe("device");
    const updated = updatePersonalMacros(key, macroReference(saved), { ...macro, name: "New name" })[0]!;
    expect(readPersonalMacros(key)).toEqual([updated]);
    for (const other of [personalMacroKey("server-b", "c", "p"), personalMacroKey("server-a", "d", "p"), personalMacroKey("server-a", "c", "q")]) {
      expect(readPersonalMacros(other)).toHaveLength(0);
    }
    expect(() => updatePersonalMacros(key, saved)).toThrow("changed");
    expect(() => currentPersonalMacro(key, saved)).toThrow("changed");
    expect(currentPersonalMacro(key, updated)).toEqual(updated);
    const damaged = JSON.stringify([null, {}, { ...saved, formula: "@arbitrary.path" }, updated]);
    data.set(key, damaged);
    expect(readPersonalMacros(key)).toEqual([updated]);
    expect(personalLibrary(key).damaged).toEqual(damaged);
    expect(() => updatePersonalMacros(key, updated)).toThrow("unreadable");
    expect(() => updatePersonalMacros(key, undefined, macro)).toThrow("unreadable");
    expect(data.get(key)).toBe(damaged);
    repairPersonalLibrary(key, damaged);
    expect(personalLibrary(key)).toEqual({ entries: [updated] });
    expect(updatePersonalMacros(key, updated)).toEqual([]);
  });
});

describe("review and audience", () => {
  it("leaves count and target prompts blank and carries only reviewed inputs and revisions", () => {
    const formula = "{@ask.dice}d10>={@ask.target}+{@attributes.strength}dF";
    const source = { ...macro, formula, visibility: "public" as const };
    expect(validHotbarFormula(formula)).toBe(true);
    expect(validHotbarFormula("5d{@ask.sides}")).toBe(false);
    const review = renderToStaticMarkup(<DiceMacroReview campaignId="c" source={source}
      actors={[actor]} visibility="public" busy={false} onRoll={vi.fn()} />);
    expect(review.match(/min="1"/g)).toHaveLength(2);
    expect(review).toContain('max="1000"');
    expect(review).toContain('max="10"');
    expect(review).toContain('placeholder="1 to 10"');
    expect(review).toContain("Enter a whole number for each prompt.");
    expect(review).toMatch(/type="submit"[^>]+disabled/);
    expect(review).not.toMatch(/Secret detail|Acrobatics/);
    const answers = [{ name: "dice", value: 6 }, { name: "target", value: 8 }];
    const data = prepareMacroRoll("c", source, "public", { actor, inputs: answers });
    expect(data).toEqual({ campaignId: "c", formula: "6d10>=8+3dF", visibility: "public", macro: {
      macroId: "mac", expectedMacroUpdatedAt: updatedAt, actorId: "actor", expectedActorUpdatedAt: updatedAt,
      inputs: answers, visibility: "public",
    } });
  });

  it("submits the exact preview and current revisions and blocks an unreviewed actor", () => {
    const request = prepareMacroRoll("c", macro, "public", { actor, inputs, d20: "advantage" });
    expect(request).toEqual({ campaignId: "c", formula: "2d20kh1+3-1", visibility: "gm_only", macro: {
      macroId: "mac", expectedMacroUpdatedAt: updatedAt, actorId: "actor", expectedActorUpdatedAt: updatedAt,
      inputs, d20: "advantage", visibility: "gm_only",
    } });
    expect(() => prepareMacroRoll("c", macro, "public", { inputs })).toThrow("Choose a character");
    expect(() => prepareMacroRoll("other", macro, "public", { actor, inputs })).toThrow("Choose a character");
    const personal = { ...macro, scope: "device" as const };
    const inline = prepareMacroRoll("c", personal, "public", { actor, inputs });
    expect(inline.macro.template).toBe(macro.formula);
    expect(JSON.stringify(inline)).not.toContain(personal.name);
    expect(macroVisibility({ ...macro, visibility: "public" }, "gm_only")).toBe("gm_only");
    expect(macroVisibility({ ...macro, visibility: "public", formula: "/GMROLL d6" }, "public")).toBe("gm_only");
    expect(() => normalizeMacro({ ...macro, visibility: "public", formula: "/gmroll d6" })).toThrow("Choose GM only");
  });

  it("renders a locked private roll with only used fields and each named prompt once", () => {
    const html = renderToStaticMarkup(<DiceMacroReview campaignId="c" source={{ ...macro, formula: macro.formula + "+@ask.bonus" }}
      actors={[actor]} visibility="public" busy={false} onRoll={vi.fn()} />);
    expect(html).toContain("Roll for GM");
    expect(html).toContain("1d20+3+0+0");
    expect(html).toContain("Strength modifier");
    expect(html.match(/type="number"/g)).toHaveLength(1);
    expect(html).not.toMatch(/Public|Acrobatics|Secret detail/);
    const editor = renderToStaticMarkup(<DiceMacroEditor screen={{ kind: "edit", scope: "device", draft: macro }}
      actors={[actor]} canManage={false} busy={false} onSave={vi.fn()} onChange={vi.fn()} />);
    expect(editor).toContain("Acrobatics skill");
    expect(editor).toContain("Variable dice and pools");
    expect(editor).toContain("{@ask.dice}d10&gt;={@ask.target}");
    expect(editor).toContain("Replace formula");
    expect(editor).not.toMatch(/Campaign|Secret detail/);
  });

  it("repeats only the sender's plain table roll, retaining the more restrictive audience", () => {
    const roll = { campaignId: "c", id: "r", userId: "p", formula: "2d6", visibility: "public" } as DiceRoll;
    const chat = { campaignId: "c", rollId: "r", userId: "p", type: "roll", visibility: "public", recipientUserIds: [] } as unknown as ChatMessage;
    expect(repeatableRoll(roll, chat, "p")?.visibility).toBe("public");
    expect(repeatableRoll({ ...roll, requiresChatModeration: true }, chat, "p")).toBeUndefined();
    expect(repeatableRoll({ ...roll, hasPrivateChatLink: true }, chat, "p")).toBeUndefined();
    expect(repeatableRoll({ ...roll, visibility: "gm_only" }, chat, "p")?.visibility).toBe("gm_only");
    expect(repeatableRoll(roll, { ...chat, visibility: "gm_only" }, "p")?.visibility).toBe("gm_only");
    expect(repeatableRoll({ ...roll, formula: "/gmroll 2d6" }, chat, "p")?.visibility).toBe("gm_only");
    for (const patch of [{ visibility: "whisper" as const }, { userId: "q" }, { actorId: "a" }, { formula: "d20+@level" }, { campaignId: "d" }]) {
      expect(repeatableRoll({ ...roll, ...patch }, chat, "p")).toBeUndefined();
    }
    expect(repeatableRoll(roll, { ...chat, recipientUserIds: ["q"] }, "p")).toBeUndefined();
  });

  it("reopens queued reviews with intact revisions and rejects a damaged audience", () => {
    storage();
    const data = prepareMacroRoll("c", macro, "public", { actor, inputs });
    const item = { kind: "roll" as const, data, userId: "p", queuedAt: Date.now(), idempotencyKey: "append:one" };
    storeOutbox("c", "p", [item, { ...item, data: { ...data, visibility: "public" } }]);
    expect(loadOutbox("c", "p")).toEqual([item]);
  });
});
