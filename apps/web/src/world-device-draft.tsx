import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat, seatStorageScope } from "./table-seat.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

export interface WorldWorkspace {
  campaignId: string;
  seat?: CampaignMemberInfo;
}

export function sameWorldWorkspace(before: WorldWorkspace, after: WorldWorkspace) {
  return before.campaignId === after.campaignId &&
    JSON.stringify(before.seat && seatStorageScope(before.seat)) === JSON.stringify(after.seat && seatStorageScope(after.seat));
}

export interface WorldFields {
  name: string;
  description: string;
}

export function validWorldFields(value: unknown): value is WorldFields {
  if (!value || typeof value !== "object") return false;
  const { name, description } = value as WorldFields;
  return typeof name === "string" && name.length <= 160 && typeof description === "string" && description.length <= 20_000;
}

type Editor = "world" | "world-record" | "world-relation";
type Source = { id: string; campaignId: string; updatedAt: string };
interface Stored<T> {
  target: string;
  revision: string | null;
  fields: T;
}

interface Options<T> extends WorldWorkspace {
  editor: Editor;
  allowed: boolean;
  busy: boolean;
  source?: Source;
  creating?: boolean;
  worldId?: string;
  initial: T;
  valid(value: unknown): value is T;
}

/** Keep independent drafts per record and per destination for new records.
 * No selection, visibility change, lifecycle action or save fires on recovery. */
export function useWorldDraft<T extends object>(options: Options<T>) {
  const { seat, campaignId, editor, allowed, busy, source, creating, initial, valid } = options;
  const right = creating && editor !== "world-relation" ? "world.create" : "world.update";
  const editable = allowed && (creating || !!source && source.campaignId === campaignId);
  const owner = editable && seat?.campaignId === campaignId && seat.permissions.includes("campaign.read")
    && seat.permissions.includes("world.read") && seat.permissions.includes(right)
    && (editor === "world" || seat.permissions.includes("world.update")) ? seat : undefined;
  const target = creating ? options.worldId ?? "unfiled" : source?.id ?? "";
  const key = localDraftKeyForSeat(editor, owner, creating ? "new" : "edit", target);
  const [stored, setStored, device] = useDeviceDraft<Stored<T> | undefined>(key, undefined, (value): value is Stored<T> => {
    if (!value || typeof value !== "object") return false;
    const row = value as Stored<T>;
    return row.target === target && valid(row.fields) &&
      (creating ? row.revision === null : typeof row.revision === "string" && !!row.revision && row.revision.length <= 64);
  });
  const local = editable && stored?.target === target ? stored : undefined;
  const revision = local ? local.revision : source?.updatedAt ?? null;
  const stale = !!source && source.updatedAt !== revision;
  const reset = () => device.reset(undefined);
  return {
    fields: local?.fields ?? initial,
    revision,
    touched: !!local,
    stale,
    update(patch: Partial<T>) {
      if (!editable || busy) return;
      setStored((previous) => {
        const current = previous?.target === target ? previous : { fields: initial, target, revision };
        return { ...current, fields: { ...current.fields, ...patch } };
      });
    },
    reset,
    notice: editable && <DeviceDraftNotice status={device.status} />,
    discard: local && <button type="button" className="ghost-button small" disabled={busy} onClick={reset}>
      {stale ? "Discard draft and load latest" : "Discard draft"}
    </button>,
  };
}
