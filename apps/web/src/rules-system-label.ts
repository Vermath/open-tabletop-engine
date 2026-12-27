import type { SystemRuntimeInfo } from "./api.js";
import { t } from "./i18n.js";
import { titleCaseLabel } from "./sheet-format.js";

export type RulesSystemNames = ReadonlyArray<Pick<SystemRuntimeInfo, "id" | "name">>;

/** Search results and older characters can refer to systems no longer installed. */
export function rulesSystemLabel(id: string, systems?: RulesSystemNames, systemName?: string): string {
  const name = systemName?.trim() || systems?.find((system) => system.id === id)?.name.trim();
  if (name && name !== id && !(id === "generic-fantasy" && name === "Generic Fantasy")) return name;
  if (id === "generic-fantasy") return t("Generic Fantasy");
  if (id === "dnd-5e-srd") return t("D&D 5.5e SRD");
  return titleCaseLabel(id);
}
