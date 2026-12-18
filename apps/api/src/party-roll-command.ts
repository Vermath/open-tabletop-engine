import type { PartyRollChallenge, PartyRollClose, PartyRollCreate } from "@open-tabletop/api-contracts";
import { isRecord, normalizeBoundedText } from "./route-input.js";

type Command = PartyRollCreate | PartyRollClose;

function only(record: Record<string, unknown>, fields: string[]) {
  return Object.keys(record).every((field) => fields.includes(field));
}

function validId(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 200;
}

function parseChallenge(value: unknown): PartyRollChallenge | undefined {
  if (!isRecord(value) || !only(value, ["dc", "rule", "audience"])) return;
  const { dc, rule, audience } = value;
  if (typeof dc !== "number" || !Number.isInteger(dc) || dc < 1 || dc > 100) return;
  if (rule !== "any" && rule !== "half" && rule !== "all") return;
  if (audience !== "gm_only" && audience !== "recipients") return;
  return { dc, rule, audience };
}

export function partyRollCommand(input: unknown): Command | undefined {
  if (!isRecord(input)) return;
  if (input.action === "close") {
    const { requestId, expectedUpdatedAt } = input;
    if (!only(input, ["action", "requestId", "expectedUpdatedAt"]) || !validId(requestId)
      || typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt))) return;
    return { action: "close", requestId, expectedUpdatedAt };
  }
  if (!only(input, ["rollId", "actorIds", "instruction", "challenge", "expectedRecipients"])) return;
  const { rollId, actorIds, expectedRecipients } = input;
  if (!validId(rollId) || !Array.isArray(actorIds) || !actorIds.length || actorIds.length > 100
    || !actorIds.every(validId) || new Set(actorIds).size !== actorIds.length) return;
  const command: PartyRollCreate = { rollId, actorIds };
  if (input.instruction !== undefined) {
    const instruction = normalizeBoundedText(input.instruction, 180);
    if (!instruction) return;
    command.instruction = instruction;
  }
  if (input.challenge !== undefined) {
    const challenge = parseChallenge(input.challenge);
    if (!challenge) return;
    command.challenge = challenge;
  }
  if (expectedRecipients !== undefined) {
    if (!Array.isArray(expectedRecipients) || expectedRecipients.length !== actorIds.length) return;
    const remaining = new Set(actorIds);
    command.expectedRecipients = [];
    for (const item of expectedRecipients) {
      if (!isRecord(item) || !only(item, ["actorId", "recipientVersion"]) || !validId(item.actorId)
        || !remaining.delete(item.actorId) || typeof item.recipientVersion !== "string" || !/^[a-f0-9]{64}$/.test(item.recipientVersion)) return;
      command.expectedRecipients.push({ actorId: item.actorId, recipientVersion: item.recipientVersion });
    }
  }
  return command;
}

/** Preserve the original two-part creation fingerprint for retries after upgrades. */
export function partyRollFingerprint(command: Command): unknown[] {
  if ("action" in command) return ["close", command.requestId, command.expectedUpdatedAt];
  const parts: unknown[] = [command.rollId, [...command.actorIds].sort()];
  if (command.instruction || command.challenge || command.expectedRecipients) {
    const versions = command.expectedRecipients?.map(({ actorId, recipientVersion }) => [actorId, recipientVersion]).sort();
    parts.push(command.instruction, command.challenge, versions);
  }
  return parts;
}
