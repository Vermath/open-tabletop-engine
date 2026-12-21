import type { PartyRestCommand, StoredPartyRest, StoredPartyRestParticipant } from "@open-tabletop/api-contracts";
import { createId, type Actor } from "@open-tabletop/core";
import { checkRestChoices, confirmRecovery, prepareRecovery } from "./party-rest-recovery.js";
import { canChooseRest, partyCharacter, partyRestBinding, type RestSeat } from "./party-rest-scope.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export const firstRest = new Date(0).toISOString();

type Entry = Record<string, unknown>;
function keys(row: Entry, allowed: string[]) {
  return Object.keys(row).every(key => allowed.includes(key));
}

export function validPartyRestCommand(input: unknown): input is PartyRestCommand {
  if (!isRecord(input) || typeof input.expectedUpdatedAt !== "string" || !input.expectedUpdatedAt ||
      typeof input.expectedUserId !== "string" || !input.expectedUserId) return false;
  const command = ["action", "expectedUpdatedAt", "expectedUserId"];
  const { action, targets, id, choice } = input;
  if (action === "apply" || action === "cancel") return keys(input, [...command, "id"]) && typeof id === "string" && !!id;
  if (action === "choose") return keys(input, [...command, "id", "actorId", "choice"]) &&
    typeof id === "string" && !!id && typeof input.actorId === "string" && !!input.actorId &&
    isRecord(choice) && keys(choice, ["hitDice", "sorcerousRestoration"]) &&
    (!("sorcerousRestoration" in choice) || typeof choice.sorcerousRestoration === "boolean") &&
    Array.isArray(choice.hitDice) && choice.hitDice.length <= 20 &&
    choice.hitDice.every(die => isRecord(die) && keys(die, ["className"]) &&
      (!("className" in die) || (typeof die.className === "string" && !!die.className.trim() && die.className.length <= 128)));
  if (action !== "invite" && action !== "prepare") return false;
  if (action === "prepare" && input.restType !== "short" && input.restType !== "long") return false;
  return keys(input, [...command, "targets", ...(action === "prepare" ? ["restType"] : [])]) &&
    Array.isArray(targets) && targets.length > 0 && targets.length <= 24 && targets.every(row =>
      isRecord(row) && keys(row, ["actorId", "expectedActorUpdatedAt", "skipStaleChoice"]) &&
      typeof row.actorId === "string" && !!row.actorId && typeof row.expectedActorUpdatedAt === "string" &&
      (!("skipStaleChoice" in row) || (action === "prepare" && typeof row.skipStaleChoice === "boolean"))) &&
    new Set(targets.map(row => row.actorId)).size === targets.length;
}

export class RestConflict extends Error {}

function recover<T>(actor: Actor, task: () => T): T {
  try { return task(); }
  catch (cause) {
    throw new RestConflict(actor.name + " · " + (cause instanceof Error ? cause.message : "Check the character sheet."));
  }
}

interface RestPlan {
  next: StoredPartyRest;
  updates?: { actor: Actor; data: Actor["data"] }[];
}

/** All checks, actor plans and rolls finish before the first stored value changes. */
export function planPartyRest(store: StateStore, seat: RestSeat, previous: StoredPartyRest | undefined, command: PartyRestCommand): RestPlan {
  const campaignId = seat.member.campaignId;
  const updatedAt = nextRevisionTimestamp(previous?.updatedAt ?? firstRest);
  const collecting = previous?.phase === "inviting" ? previous : undefined;
  const stale = "This rest changed. Review the latest choices.";
  if (command.action === "choose") {
    const participant = collecting?.participants.find(row => row.actorId === command.actorId);
    const actor = partyCharacter(store, campaignId, command.actorId);
    // Use the same reply for a withdrawn invitation, an unknown ID and another owner's character.
    if (!collecting || collecting.id !== command.id || !participant || !actor ||
        !canChooseRest(store, seat, actor) || participant.updatedAt !== command.expectedUpdatedAt ||
        participant.binding !== partyRestBinding(store, actor).binding) throw new RestConflict("This invitation is no longer current.");
    if (command.choice.hitDice.length && !seat.canRoll) throw new RestConflict("Your seat cannot roll Hit Dice.");
    recover(actor, () => checkRestChoices(actor, command.choice));
    const participants = collecting.participants.map(row => row === participant ? { ...row, choice: command.choice, updatedAt } : row);
    return { next: { ...collecting, participants, updatedAt } };
  }

  if (!seat.manager || command.expectedUpdatedAt !== (previous?.updatedAt ?? firstRest)) throw new RestConflict(stale);
  const reviewing = previous?.phase === "review" ? previous : undefined;
  if (command.action === "apply" || command.action === "cancel") {
    if (!previous || previous.id !== command.id || (!collecting && !reviewing)) throw new RestConflict(stale);
    if (command.action === "cancel") return { next: { ...previous, updatedAt, participants: [], phase: "cancelled" } };
    if (!reviewing || !reviewing.participants.length) throw new RestConflict(stale);
    const updates = reviewing.participants.map(row => {
      const actor = partyCharacter(store, campaignId, row.actorId);
      if (!actor || partyRestBinding(store, actor).binding !== row.binding) {
        throw new RestConflict("A character, owner or linked combat changed. Cancel and review the party again.");
      }
      const result = recover(actor, () => confirmRecovery(actor, reviewing.restType, row));
      return { actor, data: result.data };
    });
    return { next: { ...reviewing, updatedAt, phase: "applied", participants: [], appliedCount: updates.length }, updates };
  }

  if (reviewing || !("targets" in command) || (collecting && (command.action !== "prepare" || command.restType !== "short"))) {
    throw new RestConflict("Finish or cancel the active rest first.");
  }
  const restType = command.action === "invite" ? "short" : command.restType;
  const participants = command.targets.map((target): StoredPartyRestParticipant => {
    const { actorId, expectedActorUpdatedAt } = target;
    const actor = partyCharacter(store, campaignId, actorId);
    if (!actor || actor.updatedAt !== expectedActorUpdatedAt) throw new RestConflict("A character changed. Check your selection.");
    const { binding } = partyRestBinding(store, actor);
    const row = { actorId, expectedActorUpdatedAt, updatedAt, binding };
    if (command.action === "invite") {
      recover(actor, () => checkRestChoices(actor, { hitDice: [] }));
      return row;
    }
    const invited = collecting?.participants.find(member => member.actorId === actorId);
    if (collecting && !invited) throw new RestConflict(stale);
    // If a character or seat changed, the GM must either leave it out or
    // explicitly include its new revision with no optional spending.
    const changed = !!invited && invited.binding !== binding;
    if (changed !== ("skipStaleChoice" in target && target.skipStaleChoice === true)) throw new RestConflict(stale);
    const choice = changed ? undefined : invited?.choice;
    if (choice?.hitDice.length && !seat.canRoll) throw new RestConflict("This review requires permission to roll Hit Dice.");
    return { ...row, choice, ...recover(actor, () => prepareRecovery(actor, restType, choice)) };
  });
  return { next: {
    campaignId, restType, participants, updatedAt, phase: command.action === "invite" ? "inviting" : "review",
    id: collecting?.id ?? createId("party_rest"), createdAt: collecting?.createdAt ?? updatedAt,
  } };
}
