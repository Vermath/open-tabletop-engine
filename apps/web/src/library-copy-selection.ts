import { libraryCopyKinds, libraryCopyLimits } from "@open-tabletop/api-contracts/library-copy";
import type {
  LibraryCampaign, LibraryCatalog, LibraryCopyDraft, LibraryCopyKind, LibraryDependency, LibraryItem, LibraryReference,
} from "@open-tabletop/api-contracts";

export const kindNames: Record<LibraryCopyKind, string> = {
  scene: "Scene", handout: "Handout", journal: "Journal", encounter: "Encounter", image: "Image", table: "Table", deck: "Deck",
};
export const kinds = libraryCopyKinds;
export const itemKey = ({ kind, id }: LibraryReference) => kind + ":" + id;
export type Choice = { item: LibraryItem; name?: string };
export type LinkedChoice = { item: LibraryItem; relations: Array<LibraryDependency["relation"]> };
export const selectionLimit = libraryCopyLimits.records;
export const byteLimit = libraryCopyLimits.imageBytes;

export function selectionInfo(items: LibraryItem[], choices: Choice[]) {
  const chosen = new Set(choices.map(({ item }) => itemKey(item)));
  const byId = new Map(items.map((item) => [itemKey(item), item]));
  const related = new Map<string, LinkedChoice>();
  let bytes = 0;
  let omitted = 0;
  for (const { item } of choices) {
    bytes += item.image?.sizeBytes ?? 0;
    for (const dependency of item.dependencies) {
      const key = itemKey(dependency);
      const target = byId.get(key);
      if (!target) continue;
      if (!chosen.has(key)) omitted++;
      const entry = related.get(key) ?? { item: target, relations: [] };
      if (!entry.relations.includes(dependency.relation)) entry.relations.push(dependency.relation);
      related.set(key, entry);
    }
  }
  const group = linkedGroup(choices, byId, bytes);
  return { chosen, bytes, omitted, linked: [...related.values()], group };
}

/** Traverse outgoing, visible links only. Never pick a partial group on overflow,
 * reverse a folder link, or count shared art and journal cycles twice. */
function linkedGroup(choices: Choice[], byId: Map<string, LibraryItem>, bytes: number) {
  const visited = new Set(choices.map(({ item }) => itemKey(item)));
  const result = [...choices];
  for (const { item } of result) {
    for (const dependency of item.dependencies) {
      const key = itemKey(dependency);
      const target = byId.get(key);
      if (!target || visited.has(key)) continue;
      visited.add(key);
      bytes += target.image?.sizeBytes ?? 0;
      if (visited.size > selectionLimit || bytes > byteLimit) {
        return { problem: "All links together exceed the 40 item or 48 MiB limit. Choose links individually." };
      }
      result.push({ item: target });
    }
  }
  return { result, extra: result.slice(choices.length) };
}

export function toggleChoice(choices: Choice[], item: LibraryItem): Choice[] {
  const key = itemKey(item);
  const kept = choices.filter((entry) => itemKey(entry.item) !== key);
  if (kept.length < choices.length) return kept;
  return choices.length < selectionLimit ? [...choices, { item }] : choices;
}

export function reloadChoices(items: LibraryItem[], choices: Choice[]): Choice[] {
  const byId = new Map(items.map((item) => [itemKey(item), item]));
  return choices.flatMap(({ item, name }) => {
    const current = byId.get(itemKey(item));
    return current ? [{ item: current, name }] : [];
  });
}

export function copyDraft(
  catalog: LibraryCatalog, source: LibraryCampaign, choices: Choice[], credit: string,
): LibraryCopyDraft {
  return {
    sourceCampaignId: source.id, expectedSourceUpdatedAt: source.updatedAt, expectedUpdatedAt: catalog.destination.updatedAt,
    credit: credit.trim(),
    selection: choices.map(({ item, name }) => ({
      id: item.id, kind: item.kind, expectedUpdatedAt: item.updatedAt,
      ...(name?.trim() && name.trim() !== item.name ? { name: name.trim() } : {}),
    })),
  };
}
