import type { CampaignPresence, RealtimePresenceEnvelope } from "@open-tabletop/core";

type RealtimeRecord = Record<string, unknown>;

export type RealtimeSequenceDecision =
  | { kind: "presence"; envelope: RealtimePresenceEnvelope; needsRefresh: boolean }
  | { kind: "legacy"; event: unknown }
  | { kind: "duplicate"; event: unknown; sequence: number }
  | { kind: "contiguous"; event: unknown; sequence: number }
  | { kind: "gap"; event: unknown; expectedSequence: number; sequence: number };

function recordValue(value: unknown): RealtimeRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RealtimeRecord : undefined;
}

export function parseRealtimePayload(data: unknown): unknown {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

export function isRealtimePresenceEnvelope(value: unknown): value is RealtimePresenceEnvelope {
  const record = recordValue(value);
  if (record?.channel !== "presence" || typeof record.campaignId !== "string" || typeof record.timestamp !== "string") return false;
  return record.type === "presence.snapshot" || record.type === "presence.joined" || record.type === "presence.updated" || record.type === "presence.left";
}

export function realtimeSequenceDecision(data: unknown, lastSequence: number): RealtimeSequenceDecision {
  const event = parseRealtimePayload(data);
  if (isRealtimePresenceEnvelope(event)) {
    // The HTTP read can precede the subscription by an entire network trip.
    // Do not advance our cursor until a fresh authorized snapshot has arrived.
    const latest = event.eventSequence;
    const needsRefresh = event.type === "presence.snapshot" &&
      typeof latest === "number" && Number.isSafeInteger(latest) && latest > lastSequence;
    return { kind: "presence", envelope: event, needsRefresh };
  }
  const record = recordValue(event);
  const sequence = record?.sequence;
  if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence < 0) return { kind: "legacy", event };
  if (sequence <= lastSequence) return { kind: "duplicate", event, sequence };
  const expectedSequence = lastSequence + 1;
  if (sequence === expectedSequence) return { kind: "contiguous", event, sequence };
  return { kind: "gap", event, expectedSequence, sequence };
}

/** A slow first read must not retain table payloads or start competing reads.
 * Keep only the live roster and the newest sequence the server has announced. */
export function openingRealtime(campaignId: string) {
  let latest = 0;
  let presences: CampaignPresence[] | undefined;
  return {
    receive(message: unknown) {
      const decision = realtimeSequenceDecision(message, latest);
      if (decision.kind === "presence") {
        const { envelope } = decision;
        if (envelope.campaignId !== campaignId) return;
        if (decision.needsRefresh) latest = envelope.eventSequence!;
        if (presences || envelope.type === "presence.snapshot") presences = applyPresenceEnvelope(presences ?? [], envelope);
      } else if (decision.kind === "contiguous" || decision.kind === "gap") {
        latest = decision.sequence;
      }
    },
    afterSnapshot(sequence: number) {
      return { needsRefresh: latest > sequence, presences };
    }
  };
}

function presenceForEnvelope(envelope: RealtimePresenceEnvelope): CampaignPresence | undefined {
  return envelope.presence?.campaignId === envelope.campaignId ? envelope.presence : undefined;
}

/** The roster only needs a new render when a participant changes. The host
 * tracks heartbeat timestamps and sends a full snapshot on reconnect. */
export function updatePresenceRoster<T extends { presences: CampaignPresence[] }>(current: T, envelope: RealtimePresenceEnvelope): T {
  const next = presenceForEnvelope(envelope);
  if (envelope.type === "presence.updated" && next) {
    const previous = current.presences.find((entry) => entry.userId === next.userId && entry.campaignId === next.campaignId);
    if (previous && previous.displayName === next.displayName && previous.role === next.role &&
      previous.connectionCount === next.connectionCount && previous.connectedAt === next.connectedAt &&
      Array.isArray(previous.activeSceneIds) && Array.isArray(next.activeSceneIds) &&
      previous.activeSceneIds.length === next.activeSceneIds.length &&
      previous.activeSceneIds.every((id, index) => id === next.activeSceneIds[index])) return current;
  }
  return { ...current, presences: applyPresenceEnvelope(current.presences, envelope) };
}

export function applyPresenceEnvelope(current: readonly CampaignPresence[], envelope: RealtimePresenceEnvelope): CampaignPresence[] {
  if (envelope.type === "presence.snapshot") {
    return [...(envelope.presences ?? [])]
      .filter((presence) => presence.campaignId === envelope.campaignId)
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.userId.localeCompare(right.userId));
  }
  const presence = presenceForEnvelope(envelope);
  if (!presence) return [...current];
  if (envelope.type === "presence.left") return current.filter((candidate) => candidate.userId !== presence.userId);
  const next = current.filter((candidate) => candidate.userId !== presence.userId);
  next.push(presence);
  return next.sort((left, right) => left.displayName.localeCompare(right.displayName) || left.userId.localeCompare(right.userId));
}
