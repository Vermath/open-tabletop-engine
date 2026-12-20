import type { ContentImportEntity } from "@open-tabletop/core";

export function counted(count: number, label: string) {
  return count + " " + label + (count === 1 ? "" : "s");
}

export function foundryWarning(message: string) {
  return message !== "private_home_game_not_redistributable" && message !== "verify_actor_source_license_before_distribution";
}

/** Apply can use fewer records than the approved preview. Report any newly
 * broken links before the GM commits a smaller selection. */
export function foundrySelectionSummary(entities: ContentImportEntity[], selection: string[]) {
  const selected = new Set(selection);
  const actors = new Set(entities.flatMap((entity) => entity.kind === "actor" && selected.has(entity.id) && typeof entity.data.sourceId === "string"
    ? [entity.data.sourceId] : []));
  let children = 0;
  let unlinked = 0;
  for (const { kind, id, data } of entities) {
    if (!selected.has(id)) continue;
    if (kind === "actor" && Array.isArray(data.items)) children += data.items.length;
    if (kind === "scene" && Array.isArray(data.tokens)) {
      children += data.tokens.length;
      for (const token of data.tokens) if (token?.actorSourceId && !actors.has(token.actorSourceId)) unlinked++;
    }
  }
  return [
    counted(selected.size + children, "record") + " in this selection.",
    unlinked ? counted(unlinked, "token") + " without a selected source actor." : "",
    "Private home game use only. Scenes start inactive. Journals and tables are GM-only. Rollback requires unchanged records with no outside references."
  ].filter(Boolean).join(" ");
}
