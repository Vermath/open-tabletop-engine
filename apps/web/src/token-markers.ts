import type { TokenAura, TokenCondition } from "@open-tabletop/core";
import { slugId } from "./sheet-format.js";
import { maxAuras } from "./token-auras.js";

export const maxMarkers = 20;

/** Keep existing slugs. A non-Latin label still gets a stable, server-compatible ID. */
export function marker(name: string): TokenCondition {
  const label = name.trim();
  if (!label || label.length > 80) throw new Error("Use a name with 1 to 80 characters.");
  const fallback = () => "u-" + Array.from(label, (char) => char.codePointAt(0)!.toString(16)).join("-").slice(0, 78);
  return { id: slugId(label) || fallback(), name: label };
}

export function checkedList<T extends TokenCondition>(items: T[], limit: number): T[] {
  if (items.length > limit) throw new Error("Keep this list to " + limit + " entries.");
  if (new Set(items.map((item) => item.id)).size !== items.length ||
    new Set(items.map((item) => item.name.toLowerCase())).size !== items.length) {
    throw new Error("Choose a different name. One already matches.");
  }
  return items;
}

/** Preserve commas and semicolons in labels authored with the single-item editor. */
export function listLabel(value: string, separator: "," | ";") {
  return value.replaceAll("\\", "\\\\").replaceAll(separator, "\\" + separator);
}

function splitList(value: string, separator: "," | ";") {
  const entries: string[] = [];
  let entry = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === separator) {
      if (entry.trim()) entries.push(entry);
      entry = "";
    } else if (ch === "\\" && (value[i + 1] === separator || value[i + 1] === "\\")) {
      entry += value[++i];
    } else {
      entry += ch;
    }
  }
  if (entry.trim()) entries.push(entry);
  return entries;
}

export function parseMarkers(value: string) {
  return checkedList(splitList(value, ",").map(marker), maxMarkers);
}

export function parseAuras(value: string) {
  return checkedList(splitList(value, ";").map((item): TokenAura => {
    const match = /^(.+?):\s*(\d+)\s*(?::\s*(#[a-f\d]{6}))?$/i.exec(item.trim());
    if (!match || !Number.isSafeInteger(Number(match[2]))) throw new Error("Use the form Name:15:#38bdf8 for each aura.");
    return { ...marker(match[1]!), radius: Number(match[2]), ...(match[3] ? { color: match[3] } : {}) };
  }), maxAuras);
}

export function replaceAura(current: TokenAura[], previous: TokenAura | undefined, next: TokenAura) {
  if (!previous) return checkedList([...current, next], maxAuras);
  const existing = current.find((aura) => aura.id === previous.id);
  if (!existing || existing.name !== previous.name || existing.radius !== previous.radius || existing.color !== previous.color) {
    throw new Error("This aura changed. Review the latest version before editing it again.");
  }
  return checkedList(current.map((aura) => aura === existing ? { ...next, id: previous.id } : aura), maxAuras);
}
