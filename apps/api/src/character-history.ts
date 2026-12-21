import type {
  CharacterAdvancementEntry, CharacterAdvancementHistory, StoredCharacterHistory, UndoCharacterAdvancement,
} from "@open-tabletop/api-contracts";
import { createEvent, createId, type Actor, type Item } from "@open-tabletop/core";
import type { Dnd5eSrdAdvancementPreviewRequest } from "@open-tabletop/system-sdk";
import { actorItems, canCampaign, itemAudienceChange } from "./campaign-record-access.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { historyLimit } from "./character-history-archive.js";
import { nextSpellRevision } from "./actor-spells.js";
import { hashStableJson } from "./stable-json.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { saveActorChange, type ActorMutation } from "./system-actor-changes.js";

type Data = Actor["data"];
type Checkpoint = NonNullable<StoredCharacterHistory["checkpoint"]>;
type Advancement = {
  path: { className: string; nextClassLevel: number };
  request: Omit<Dnd5eSrdAdvancementPreviewRequest, "actor" | "serverAlwaysPreparedSpellIds">;
  roll?: { total: number };
};

function label(value: string) {
  const text = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").trim();
  return text.length > 240 ? text.slice(0, 239) + "…" : text || "—";
}

function titleCase(value: string) {
  const words = value.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function classes(data: Data) {
  if (!Array.isArray(data.classes)) return typeof data.class === "string" ? [data.class, data.level].join(" ") : undefined;
  return data.classes.flatMap((row) => isRecord(row) && typeof row.className === "string"
    && typeof row.level === "number" ? [row.className + " " + row.level] : []).join(" / ");
}

function display(value: unknown) {
  if (typeof value === "number" || typeof value === "string") return label(String(value));
  if (isRecord(value) && typeof value.current === "number" && typeof value.max === "number") return value.current + "/" + value.max;
  return "—";
}

/** Only named progression fields belong in a summary, never raw data, private notes, or other sheet metadata. */
function changes(before: Data, after: Data) {
  const result: CharacterAdvancementEntry["changes"] = [];
  function compare(name: string, from: unknown, to: unknown) {
    const previous = display(from);
    const next = display(to);
    if (previous !== next && result.length < 96) result.push({ label: label(name), before: previous, after: next });
  }
  compare("Classes", classes(before), classes(after));
  for (const [key, name] of Object.entries({
    level: "Level", rank: "Rank", hp: "Hit points", strain: "Strain", composure: "Composure",
    proficiencyBonus: "Proficiency bonus", hitDice: "Hit dice",
  })) compare(name, before[key], after[key]);
  for (const key of ["attributes", "skills", "aptitudes", "spellSlots", "pactSlots", "resources"]) {
    const previous = isRecord(before[key]) ? before[key] : {};
    const next = isRecord(after[key]) ? after[key] : {};
    for (const field of new Set([...Object.keys(previous), ...Object.keys(next)])) {
      const name = key.endsWith("Slots") ? titleCase(key) + " · " + field.replace(/^level/i, "") : titleCase(field);
      compare(name, previous[field], next[field]);
    }
  }
  return result;
}

function choices(before: Data, after: Data, prepared?: Advancement) {
  const result: string[] = [];
  if (prepared) {
    const { request, roll } = prepared;
    if (request.subclassId) result.push("Subclass · " + titleCase(request.subclassId));
    if (request.featId) result.push("Feat · " + titleCase(request.featId));
    if (request.skillExpertiseChoices?.length) result.push("Expertise · " + request.skillExpertiseChoices.map(titleCase).join(", "));
    if (request.weaponMasteryChoices?.length) result.push("Mastery · " + request.weaponMasteryChoices.map(titleCase).join(", "));
    if (request.wizardSpellbookRecovery?.length) result.push("Restored spellbook · " + request.wizardSpellbookRecovery.map(titleCase).join(", "));
    if (request.wizardSpellbookAdditions?.length) result.push("Spellbook · " + request.wizardSpellbookAdditions.map(titleCase).join(", "));
    if (request.classCantripChoices?.length) result.push("Cantrips · " + request.classCantripChoices.map(titleCase).join(", "));
    if (request.classPreparedSpellChoices?.length) result.push("Prepared · " + request.classPreparedSpellChoices.map(titleCase).join(", "));
    if (roll) result.push("HP roll · " + roll.total);
    else if (request.hitPointMode === "fixed") result.push("Fixed HP");
  }
  for (const field of ["features", "milestones", "breakthroughs", "skillProficiencies", "toolProficiencies", "armorTraining", "weaponProficiencies"]) {
    const previous = new Set(Array.isArray(before[field]) ? before[field] : []);
    const current = after[field];
    if (Array.isArray(current)) {
      for (const feature of current) {
        if (result.length >= 64) break;
        if (typeof feature === "string" && !previous.has(feature)) {
          result.push(field.endsWith("Proficiencies") || field === "armorTraining" ? "Proficiency · " + titleCase(feature) : feature);
        }
      }
    }
  }
  return result.map(label);
}

export function captureAdvancement(actor: Actor, planned: { existing?: Item }[]) {
  return {
    data: structuredClone(actor.data),
    spells: planned.flatMap(({ existing }) => existing
      ? [{ id: existing.id, name: existing.name, data: structuredClone(existing.data) }] : []),
  };
}

function historyFor(store: StateStore, actor: Actor) {
  return store.state.characterHistories.find((row) => row.actorId === actor.id && row.campaignId === actor.campaignId);
}

/** Revisions and data both matter. An archive restore can change data under the same timestamp. */
export function characterRevision(actor: Actor, items: Item[]) {
  return hashStableJson({ actor, items: [...items].sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1) });
}

export function recordAdvancement(
  store: StateStore, prior: ReturnType<typeof captureAdvancement>, actor: Actor, spells: Item[], title: string, prepared?: Advancement,
) {
  const { campaignId, systemId, id: actorId, updatedAt } = actor;
  let history = historyFor(store, actor);
  if (!history) {
    history = { id: createId("career"), campaignId, systemId, actorId, createdAt: updatedAt, updatedAt, entries: [], olderCount: 0 };
    store.state.characterHistories.push(history);
  }
  const existing = new Set(prior.spells.map((spell) => spell.id));
  const added = spells.filter((spell) => !existing.has(spell.id));
  const entry: CharacterAdvancementEntry = {
    id: createId("advance"), recordedAt: updatedAt,
    title: label(prepared ? prepared.path.className + " " + prepared.path.nextClassLevel : title),
    choices: choices(prior.data, actor.data, prepared),
    changes: changes(prior.data, actor.data),
    addedSpells: added.slice(0, 256).map((spell) => label(spell.name)),
    updatedSpells: spells.filter((spell) => existing.has(spell.id)).slice(0, 256).map((spell) => label(spell.name)),
  };
  history.updatedAt = updatedAt;
  history.entries.unshift(entry);
  if (history.entries.length > historyLimit) {
    history.entries.length = historyLimit;
    history.olderCount = Math.min(Number.MAX_SAFE_INTEGER, history.olderCount + 1);
  }
  // Only the most recent advancement has a reversible state. Very large legacy
  // sheets still get a timeline without retaining an unbounded second copy.
  const checkpoint: Checkpoint = {
    ...prior, entryId: entry.id, createdSpellIds: added.map((spell) => spell.id),
    afterRevision: updatedAt, afterHash: characterRevision(actor, actorItems(store, actor)),
  };
  if (Buffer.byteLength(JSON.stringify(checkpoint)) <= 2 * 1024 * 1024) history.checkpoint = checkpoint;
  else delete history.checkpoint;
  return entry;
}

function canUndo(store: StateStore, { actor, userId }: ActorMutation, history: StoredCharacterHistory):
  { error: string } | { latest: CharacterAdvancementEntry; checkpoint: Checkpoint } {
  const latest = history.entries[0];
  const checkpoint = history.checkpoint;
  if (!latest || latest.undoneAt) return { error: "The last advancement has already been undone." };
  if (latest.fromArchive) return { error: "Imported history is read-only." };
  if (!checkpoint || checkpoint.entryId !== latest.id) return { error: "No recovery copy is available for this advancement." };
  if (!canCampaign(store, userId, actor.campaignId, "actor.update")) {
    return { error: "Only a GM or character manager can reverse a level and its benefits." };
  }
  if (actor.updatedAt !== checkpoint.afterRevision || actor.systemId !== history.systemId ||
    characterRevision(actor, actorItems(store, actor)) !== checkpoint.afterHash) {
    return { error: "This sheet or its items changed after advancement. Undo would overwrite later play." };
  }
  if (store.state.pendingAdvancements.some((row) => row.actorId === actor.id && row.actorUpdatedAt === actor.updatedAt)) {
    return { error: "Cancel the pending advancement before undoing this one." };
  }
  return { latest, checkpoint };
}

export function characterHistory(store: StateStore, editor: ActorMutation): CharacterAdvancementHistory {
  const actorId = editor.actor.id;
  const history = historyFor(store, editor.actor);
  if (!history) return { actorId, entries: [], olderCount: 0 };
  const availability = canUndo(store, editor, history);
  return {
    actorId, entries: history.entries, olderCount: history.olderCount,
    ...("error" in availability ? { undoUnavailable: availability.error }
      : { undo: { entryId: availability.latest.id, expectedUpdatedAt: availability.checkpoint.afterRevision } }),
  };
}

export function undoAdvancement(deps: AuthenticatedCampaignRoutes, editor: ActorMutation, command: UndoCharacterAdvancement) {
  const { store, broadcast } = deps;
  const { actor, userId } = editor;
  const history = historyFor(store, actor);
  if (!history || history.entries[0]?.id !== command.entryId || actor.updatedAt !== command.expectedUpdatedAt) {
    return { error: "The advancement changed. Review the latest history." };
  }
  const available = canUndo(store, editor, history);
  if ("error" in available) return { error: available.error };
  const { latest, checkpoint } = available;
  const inventory = actorItems(store, actor);
  const spells = new Map(inventory.filter((item) => item.type === "spell").map((item) => [item.id, item]));
  const removing = new Set(checkpoint.createdSpellIds);
  const removed = [...spells.values()].filter((item) => removing.has(item.id));
  if (removed.length !== removing.size || checkpoint.spells.some(({ id }) => !spells.has(id) || removing.has(id))) {
    return { error: "The original spell inventory is no longer available." };
  }
  const changedAt = nextSpellRevision(actor, inventory);
  actor.data = structuredClone(checkpoint.data);
  actor.updatedAt = changedAt;
  const restored = checkpoint.spells.map((saved) => {
    const item = spells.get(saved.id)!;
    item.data = structuredClone(saved.data);
    item.name = saved.name;
    item.updatedAt = changedAt;
    return item;
  });
  if (removed.length) {
    const deleting = new Set(removed);
    store.state.items = store.state.items.filter((item) => !deleting.has(item));
  }
  latest.undoneAt = changedAt;
  history.updatedAt = changedAt;
  delete history.checkpoint;
  saveActorChange(deps, editor, {
    action: "system.actor.advancementUndone",
    before: { entryId: latest.id, actorUpdatedAt: command.expectedUpdatedAt },
    after: { actorUpdatedAt: changedAt, restoredSpellIds: restored.map((item) => item.id), removedSpellIds: checkpoint.createdSpellIds },
  });
  for (const item of restored) broadcast(createEvent({
    campaignId: actor.campaignId, type: "item.updated", actorUserId: userId, targetId: item.id, payload: item,
  }));
  for (const item of removed) broadcast(createEvent({
    campaignId: actor.campaignId, type: "item.deleted", actorUserId: userId, targetId: item.id, payload: item,
  }), itemAudienceChange(store, item));
  return { receipt: { actorId: actor.id, updatedAt: changedAt, itemCount: inventory.length - removed.length } };
}
