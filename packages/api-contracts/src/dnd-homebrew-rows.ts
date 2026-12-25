// Which rows of pinned campaign content a character has actually earned.
type Fields = Record<string, unknown>;
export const homebrewFields = (raw: unknown): Fields => raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Fields : {};
const same = (value: unknown, name: string) => typeof value === "string" && value.trim().toLowerCase() === name.trim().toLowerCase();

/** Total level, or the level in one class. */
export function homebrewLevel(data: Fields, className?: string): number {
  const rows = (Array.isArray(data.classes) ? data.classes : []).map(homebrewFields).flatMap((row) => {
    const name = row.className ?? row.class, level = Math.floor(Number(row.level));
    return typeof name === "string" && name.trim() && level > 0 ? [{ name, level }] : [];
  });
  if (!rows.length && typeof data.class === "string" && data.class.trim()) rows.push({ name: data.class, level: Math.max(1, Math.floor(Number(data.level ?? 1)) || 1) });
  if (className) return rows.find((row) => same(row.name, className))?.level ?? 0;
  return rows.length ? rows.reduce((sum, row) => sum + row.level, 0) : Math.max(1, Math.floor(Number(data.level ?? 1)) || 1);
}

export interface HomebrewSource {
  id: string;
  name: string;
  type: "class" | "subclass" | "species" | "feat";
  /** Class level for class content, character level for the rest. */
  level: number;
  rules: Fields;
}
export interface HomebrewRow { source: HomebrewSource; index: number; name: string; row: Fields }

/** Pinned entries that apply to this sheet. The host pins them after a GM review,
 * and a raw sheet edit can't add one. */
export function homebrewSources(data: Fields): HomebrewSource[] {
  const result: HomebrewSource[] = [];
  const seen = new Set<string>();
  for (const key of ["dnd5eCustomClasses", "dnd5eCustomSubclasses", "dnd5eHomebrew", "dnd5eCustomFeats"]) {
    const entries = data[key];
    if (!Array.isArray(entries)) continue;
    for (const raw of entries) {
      const { id, name, type, provenance } = homebrewFields(raw);
      const rules = homebrewFields(homebrewFields(raw).data);
      if (typeof id !== "string" || !id.startsWith("campaign-item:") || seen.has(id) || typeof name !== "string" ||
          homebrewFields(provenance).sourceKind !== "user" || homebrewFields(provenance).systemId !== "dnd-5e-srd" ||
          rules.customContentKind !== type || rules.builderSchemaVersion !== "1.0.0") continue;
      let level = 0;
      if (key === "dnd5eCustomClasses" && type === "class") level = homebrewLevel(data, name);
      else if (key === "dnd5eCustomSubclasses" && type === "subclass" && typeof rules.parentClass === "string") {
        const parent = rules.parentClass;
        const chosen = Object.entries(homebrewFields(data.subclasses)).find(([entry]) => same(entry, parent))?.[1] ??
          (same(data.class, parent) ? data.subclass : undefined);
        if ((!same(chosen, id) && !same(chosen, name)) || typeof rules.selectionLevel !== "number") continue;
        level = homebrewLevel(data, parent);
        if (level < rules.selectionLevel) continue;
      } else if (key === "dnd5eHomebrew" && type === "species" && same(data.species, name)) level = homebrewLevel(data);
      else if (type === "feat" && (key === "dnd5eHomebrew" || key === "dnd5eCustomFeats") &&
          Array.isArray(data.feats) && (data.feats.includes(id) || (key === "dnd5eHomebrew" && data.feats.includes(name)))) level = homebrewLevel(data);
      if (!level) continue;
      seen.add(id);
      result.push({ id, name, type: type as HomebrewSource["type"], level, rules });
    }
  }
  return result;
}

export function homebrewRows(data: Fields): HomebrewRow[] {
  return homebrewSources(data).flatMap((source) => {
    const { type, rules, level } = source;
    const rows = type === "species" ? rules.traits : type === "feat" ? rules.benefits : rules.features;
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((raw, index): HomebrewRow[] => {
      const row = homebrewFields(raw);
      if (typeof row.name !== "string" || !row.name.trim()) return [];
      if ((type === "class" || type === "subclass") &&
          (typeof row.level !== "number" || !Number.isInteger(row.level) || row.level < 1 || row.level > level)) return [];
      return [{ source, index, name: row.name, row }];
    });
  });
}
