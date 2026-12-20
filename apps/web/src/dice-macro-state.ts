import { browserUuid } from "./browser-uuid.js";
import { validMacroInvitation, type Actor, type ChatMessage, type DiceMacro, type DiceMacroReview, type DiceRoll } from "@open-tabletop/core";
import { macroLimits, parseDiceMacro, resolveDiceMacro, type MacroD20, type MacroInput } from "@open-tabletop/dice-engine";
import type { Snapshot } from "./api.js";
import { openDeviceCopy } from "./local-draft-storage.js";
import { canUseHotbarActor, type HotbarPin } from "./personal-hotbar-state.js";
import { tableStorageKey } from "./table-path.js";
import { activeTableSeat } from "./table-seat.js";
import type { PaletteCommand } from "./command-palette.js";

export type MacroAudience = DiceMacro["visibility"];
export type MacroScope = "campaign" | "device";
export type MacroFields = Pick<DiceMacro, "name" | "formula" | "visibility">;
export type MacroDraft = MacroFields & { scope: MacroScope };
export type MacroEntry = MacroFields & { id: string; updatedAt: string; scope: MacroScope };
export type MacroReference = Pick<MacroEntry, "id" | "scope" | "updatedAt">;
export type InlineMacro = { scope: "inline"; formula: string; visibility: MacroAudience };
export type MacroSource = MacroEntry | InlineMacro;

export type MacroScreen =
  | { kind: "library"; query?: string }
  | { kind: "edit"; source?: MacroReference; draft: MacroFields; scope: MacroScope }
  | { kind: "invite"; source: MacroReference }
  | { kind: "review"; source: MacroReference | InlineMacro; visibility: MacroAudience; privateOnly?: boolean; inviteMessageId?: string };

export interface MacroControls {
  entries: MacroEntry[];
  open(): void;
  create(): void;
  review(entry: MacroEntry): void;
  reviewInvitation?(messageId: string): void;
  reviewFormula(formula: string, visibility: DiceRoll["visibility"], onRolled?: () => void): void;
  run(entry: MacroEntry, privateOnly?: boolean): Promise<void>;
}

export interface MacroRoll {
  campaignId: string;
  formula: string;
  visibility: MacroAudience;
  macro: DiceMacroReview;
}

export interface MacroUpdate {
  scope: MacroScope;
  source?: MacroReference;
  fields?: MacroFields;
}

export function macroSeat(snapshot: Snapshot, campaignId: string, userId: string, epoch: number) {
  const member = activeTableSeat(snapshot, campaignId, userId, epoch);
  if (!member?.permissions.includes("dice.roll")) return;
  const canManage = member.permissions.includes("campaign.update");
  const canRespond = member.permissions.includes("chat.read");
  const canInvite = canManage && canRespond && member.permissions.includes("chat.write");
  const actors = snapshot.actors.filter((actor) => actor.campaignId === campaignId && canUseHotbarActor(actor, userId, member.permissions));
  const entries: MacroEntry[] = snapshot.diceMacros.filter((entry) => entry.campaignId === campaignId
    && (entry.visibility === "public" || (canManage && entry.visibility === "gm_only")))
    .map(({ id, name, formula, visibility, updatedAt }) => ({ scope: "campaign", id, name, formula, visibility, updatedAt }));
  return { actors, entries, canManage, canInvite, canRespond, member };
}

export function validMacroDraft(value: unknown, canManage: boolean): value is MacroDraft {
  const draft = value as MacroDraft;
  return typeof draft?.name === "string" && draft.name.length <= 120 && Object.keys(draft).length === 4 &&
    (draft.scope === "device" || (canManage && draft.scope === "campaign")) &&
    (draft.visibility === "public" || draft.visibility === "gm_only") &&
    typeof draft.formula === "string" && draft.formula.length <= macroLimits.length &&
    !draft.formula.trimStart().replace(/^\/(?:r|roll|gmroll)(?:\s|$)/i, "").includes("/");
}

export function macroReference({ id, updatedAt, scope }: MacroEntry): MacroReference {
  return { scope, id, updatedAt };
}

export function findMacro(entries: MacroEntry[], reference: MacroReference) {
  return entries.find((item) => item.id === reference.id && item.scope === reference.scope);
}

export function macroKey(entry: MacroReference) {
  return entry.scope + ":" + entry.id;
}

export function macroPalette(entries: MacroEntry[]): PaletteCommand[] {
  return [
    { id: "macros", label: "Open dice macros", section: "Dice", keywords: "create saved formula library hotbar" },
    ...entries.map((entry) => ({
      id: "macro:" + macroKey(entry), label: "Roll " + entry.name, section: "Dice",
      keywords: "macro " + entry.formula,
      hint: [entry.scope === "device" ? "Personal" : "Campaign", privateMacro(entry) ? "GM only" : ""].filter(Boolean).join(" · "),
    })),
  ];
}

export function privateMacro(source: Pick<MacroFields, "formula" | "visibility">) {
  return source.visibility === "gm_only" || /^\/gmroll\s/i.test(source.formula.trim());
}

export function publicCampaignMacro(entry?: MacroEntry): entry is MacroEntry & { scope: "campaign"; visibility: "public" } {
  return entry?.scope === "campaign" && entry.visibility === "public" && !privateMacro(entry);
}

/** Resolve from this seat's current library. Never look up by name or upgrade an old invitation to a newer formula. */
export function invitedMacro(campaignId: string, message: ChatMessage | undefined, entries: MacroEntry[]) {
  if (!message || message.campaignId !== campaignId || !validMacroInvitation(message)) return;
  const { macroId, expectedMacroUpdatedAt } = message.macroInvite!;
  return entries.find((entry) => publicCampaignMacro(entry) && entry.id === macroId && entry.updatedAt === expectedMacroUpdatedAt);
}

export function macroPin(entry: MacroEntry): HotbarPin {
  return { kind: "macro", macroId: entry.id, ...(entry.scope === "device" && { personal: true }),
    ...(privateMacro(entry) && { privateOnly: true }) };
}

export function macroVisibility(source: MacroSource, requested: DiceRoll["visibility"]): MacroAudience {
  return requested !== "public" || privateMacro(source) ? "gm_only" : "public";
}

/** Repeating a numeric table roll never reruns sheet actions or promotes private records. */
export function repeatableRoll(roll: DiceRoll, message: ChatMessage, userId: string): InlineMacro | undefined {
  if (roll.requiresChatModeration || roll.hasPrivateChatLink || roll.actorId || roll.heroicInspiration
    || roll.userId !== userId || message.userId !== userId || message.rollId !== roll.id
    || roll.campaignId !== message.campaignId || message.type !== "roll" || message.recipientUserIds?.length !== 0
    || roll.visibility === "whisper" || message.visibility === "whisper" || roll.formula.includes("@")) return;
  return {
    scope: "inline", formula: roll.formula,
    visibility: roll.visibility === "public" && message.visibility === "public" && !/^\/gmroll\s/i.test(roll.formula.trim()) ? "public" : "gm_only",
  };
}

export function prepareMacroRoll(campaignId: string, source: MacroSource, visibility: MacroAudience,
  options: { actor?: Actor; inputs?: MacroInput[]; d20?: MacroD20; inviteMessageId?: string } = {}): MacroRoll {
  const inviteMessageId = options.inviteMessageId;
  if (inviteMessageId && (source.scope !== "campaign" || !publicCampaignMacro(source))) throw new Error("This invitation is unavailable.");
  const plan = parseDiceMacro(source.formula);
  const actor = plan.fields.length ? options.actor : undefined;
  if (plan.fields.length && actor?.campaignId !== campaignId) throw new Error("Choose a character you control.");
  const { inputs = [], d20 } = options;
  const result = resolveDiceMacro(plan, { inputs, d20, data: actor?.data });
  const audience = macroVisibility(source, visibility);
  return {
    campaignId, formula: result.formula, visibility: audience,
    macro: {
      ...(source.scope === "campaign" ? { macroId: source.id, expectedMacroUpdatedAt: source.updatedAt, ...(inviteMessageId && { inviteMessageId }) }
        : { template: source.formula }),
      ...(actor ? { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt } : {}),
      visibility: audience, inputs, ...(d20 ? { d20 } : {}),
    },
  };
}

export const personalLimit = 48;
export function personalMacroKey(base: string, campaignId: string, userId: string) {
  return tableStorageKey("otte:personalMacros:1:" + JSON.stringify([base, campaignId, userId]));
}

export function normalizeMacro(fields: MacroFields): MacroFields {
  const { visibility } = fields;
  const name = fields.name.trim();
  const formula = fields.formula.trim();
  if (!name || name.length > 120) throw new Error("Name this macro in 120 characters or fewer.");
  if (visibility !== "public" && visibility !== "gm_only") throw new Error("Choose an audience.");
  if (formula.length > macroLimits.length) throw new Error("This formula is too long.");
  if (parseDiceMacro(formula).gmOnly && visibility !== "gm_only") throw new Error("Choose GM only for a /gmroll formula.");
  return { name, formula, visibility };
}

export interface PersonalLibrary {
  entries: MacroEntry[];
  damaged?: string;
  blocked?: true;
}

function parsePersonalMacros(raw: string | null): PersonalLibrary {
  if (raw === null) return { entries: [] };
  let items: unknown;
  try { items = JSON.parse(raw); } catch { return { entries: [], damaged: raw }; }
  if (!Array.isArray(items)) return { entries: [], damaged: raw };
  const records = new Map<string, MacroEntry>();
  for (const item of items.slice(0, personalLimit)) {
    if (!item || item.scope !== "device" || typeof item.id !== "string" || !item.id ||
      typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt))) continue;
    try {
      records.set(item.id, { ...normalizeMacro(item), id: item.id, scope: "device", updatedAt: item.updatedAt });
    } catch { /* One damaged shortcut must not hide the rest. */ }
  }
  return { entries: [...records.values()], ...(items.length !== records.size && { damaged: raw }) };
}

export function personalLibrary(key: string): PersonalLibrary {
  try { return parsePersonalMacros(localStorage.getItem(key)); }
  catch { return { entries: [], blocked: true }; }
}

export function readPersonalMacros(key: string) {
  return personalLibrary(key).entries;
}

const libraryChanged = "Your library changed. Reopen Macros to review the current copy.";
const saveFailed = "This browser could not save your personal macros. Check available storage.";

/** A repair is the only write allowed to omit unreadable records. Check the
 * exact damaged copy the user downloaded, including any unreadable bytes. */
function editLibrary(key: string, repair?: string) {
  const copy = openDeviceCopy(key, localStorage);
  if (copy.initial === undefined) throw new Error(saveFailed);
  const { entries, damaged } = parsePersonalMacros(copy.initial);
  if (damaged !== repair) {
    if (repair !== undefined) throw new Error(libraryChanged);
    throw new Error("Personal macros contain unreadable entries. Reopen Macros and repair the library first.");
  }
  return {
    entries,
    save(next: MacroEntry[]) {
      const status = copy.change(JSON.stringify(next));
      if (status === "conflict") throw new Error(libraryChanged);
      if (status !== "saved") throw new Error(saveFailed);
    },
  };
}

export function repairPersonalLibrary(key: string, reviewed: string) {
  const library = editLibrary(key, reviewed);
  library.save(library.entries);
}

// A backup never supplies document IDs, timestamps, links to the hotbar or campaign entries.
export function addPersonalMacros(key: string, reviewed: MacroEntry[], additions: MacroFields[]) {
  const { entries: current, save } = editLibrary(key);
  if (JSON.stringify(current) !== JSON.stringify(reviewed)) {
    throw new Error("Your library changed. Reopen the backup to review the current copy.");
  }
  if (!additions.length || current.length + additions.length > personalLimit) {
    throw new Error("Choose at least one macro and stay within the personal limit.");
  }
  const updatedAt = new Date().toISOString();
  const next = additions.map((fields): MacroEntry => ({
    ...normalizeMacro(fields), id: browserUuid(), scope: "device", updatedAt,
  }));
  save([...next, ...current]);
}

export function currentPersonalMacro(key: string, source: MacroReference) {
  const current = findMacro(readPersonalMacros(key), source);
  if (!current || current.updatedAt !== source.updatedAt) {
    throw new Error("This macro changed in another tab. Reopen it to review the latest version.");
  }
  return current;
}

export function updatePersonalMacros(key: string, source?: MacroReference, fields?: MacroFields): MacroEntry[] {
  const { entries: stored, save } = editLibrary(key);
  const current = source && findMacro(stored, source);
  if (source && (!current || current.updatedAt !== source.updatedAt)) {
    throw new Error("This macro changed in another tab. Reopen it to review the latest version.");
  }
  const others = stored.filter((row) => row.id !== source?.id);
  if (fields) {
    if (others.length >= personalLimit) throw new Error("Remove an unused personal macro before adding another.");
    const updatedAt = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString();
    others.unshift({ scope: "device", id: current?.id ?? browserUuid(), ...normalizeMacro(fields), updatedAt });
  }
  save(others);
  return others;
}
