import type { RollableTable, RollableTableEntry } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { journalWriterAccess } from "./journal-commands.js";
import { titleCaseLabel } from "./sheet-format.js";

export type ResultLink = NonNullable<RollableTableEntry["link"]>;
export type TableSources = Pick<Snapshot, "journals" | "items" | "rollableTables">;
export type TableTarget = { link: ResultLink; label: string; description: string };
export interface TableLinks {
  campaignId: string;
  userId: string;
  canManage: boolean;
  choices(): readonly TableTarget[];
  get(link: ResultLink): TableTarget | undefined;
  table(id: string): RollableTable | undefined;
}

export function validResultLink(value: unknown): value is ResultLink {
  const link = value as ResultLink;
  return (link?.kind === "journal" || link?.kind === "actor" || link?.kind === "item") &&
    typeof link.id === "string" && link.id.trim() !== "" && link.id.length <= 256 && Object.keys(link).length === 2;
}

export const linkKey = ({ kind, id }: ResultLink) => kind + ":" + id;

/** Resolve names and preview text from the current seat's projected records only.
 * A draft stores the kind and ID, never a copy of a record or a resolved title. */
function readableRecords(seat: CampaignMemberInfo, actors: Snapshot["actors"], { journals, items }: TableSources) {
  const records = new Map<string, TableTarget>();
  function add(link: ResultLink, label: string, description: string) {
    if (validResultLink(link)) records.set(linkKey(link), { link, label, description });
  }
  for (const journal of journals) {
    if (journal.campaignId !== seat.campaignId || journalWriterAccess(journal, seat, actors) !== "readable") continue;
    add({ kind: "journal", id: journal.id }, "Journal · " + journal.title,
      journal.body || (journal.kind === "folder" ? "Journal folder" : "Empty journal entry"));
  }
  if (!seat.permissions.includes("actor.read")) return records;
  const bags = new Set<string>();
  for (const actor of actors) {
    if (actor.campaignId !== seat.campaignId) continue;
    // A public identity can be linked even when the sheet and its bag are private.
    add({ kind: "actor", id: actor.id }, "Character · " + actor.name,
      titleCaseLabel(actor.type) + " · " + titleCaseLabel(actor.systemId));
    if (!("redacted" in actor && actor.redacted) && (actor.ownerUserId === seat.userId ||
        seat.permissions.includes("actor.readPrivate") || actor.permissions?.[seat.userId]?.includes("actor.readPrivate"))) {
      bags.add(actor.id);
    }
  }
  for (const item of items) {
    if (item.campaignId !== seat.campaignId || ("redacted" in item && item.redacted) ||
        item.type === "redacted" || (item.actorId && !bags.has(item.actorId))) continue;
    const text = [item.data?.description, item.data?.summary].find(value => typeof value === "string" && value.trim());
    add({ kind: "item", id: item.id }, "Item · " + item.name, typeof text === "string" ? text : titleCaseLabel(item.type));
  }
  return records;
}

/** Don't build an inventory index just to type into chat. Each new snapshot of
 * relevant records gets fresh lookups and drops any previously readable text. */
export function tableLinkIndex(seat?: CampaignMemberInfo, actors: Snapshot["actors"] = [], source?: TableSources): TableLinks | undefined {
  if (!source || !seat?.active || seat.userId !== seat.user.id || !seat.permissions.includes("campaign.read")) return;
  const canManage = seat.permissions.includes("campaign.update");
  const { rollableTables, items, journals } = source;
  let byKey: Map<string, TableTarget> | undefined;
  let ordered: TableTarget[] | undefined;
  let tables: Map<string, RollableTable> | undefined;
  const records = () => byKey ??= readableRecords(seat, actors, { journals, items });
  return {
    campaignId: seat.campaignId, userId: seat.userId, canManage,
    choices: () => ordered ??= [...records().values()].sort((a, b) => a.label.localeCompare(b.label)),
    get: (link) => records().get(linkKey(link)),
    table(id) {
      if (!seat.permissions.includes("chat.read")) return;
      tables ??= new Map(rollableTables?.filter(t => t.campaignId === seat.campaignId &&
        (canManage || t.visibility === "public")).map(t => [t.id, t]));
      return tables.get(id);
    },
  };
}
