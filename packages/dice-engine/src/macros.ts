import { parseFormula } from "./index.js";

export type MacroD20 = "normal" | "advantage" | "disadvantage";
export interface MacroInput { name: string; value: number }
export interface MacroField { path: string; label: string }
export interface MacroPlan {
  gmOnly: boolean;
  d20?: MacroD20;
  fields: MacroField[];
  prompts: string[];
  terms: { sign: 1 | -1; text: string; field?: MacroField; prompt?: string }[];
}

export const macroLimits = { length: 4096, prompts: 6, input: 9999, name: 32 } as const;
const shortNames = new Map(Object.entries({
  str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma",
}));

function validName(name: string) {
  return /^[a-z][a-z0-9_]{0,31}$/i.test(name) && name !== "constructor" && name !== "prototype";
}

export function macroInputLabel(name: string): string {
  return name.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (value) => value.toUpperCase());
}

function fieldFor(raw: string): MacroField {
  if (raw === "level" || raw === "proficiencyBonus") return { path: raw, label: raw === "level" ? "Level" : "Proficiency bonus" };
  // Keep the dice engine's historical @abilities.str.mod and @str-mod spellings
  // as aliases for the @attributes.strength used by character actions.
  const alias = /^abilities\.([a-z]+)\.mod$/i.exec(raw)?.[1];
  const path = alias ? "attributes." + (shortNames.get(alias.toLowerCase()) ?? alias) : raw;
  const match = /^(attributes|aptitudes|skills)\.([^.]+)$/.exec(path);
  if (!match || !validName(match[2]!)) throw new Error("Use a listed character field or a prompt such as @ask.bonus.");
  const kind = match[1] === "attributes" ? "modifier" : match[1] === "aptitudes" ? "aptitude" : "skill";
  return { path, label: macroInputLabel(match[2]!) + " " + kind };
}

function firstD20(text?: string): MacroD20 | undefined {
  if (!text) return;
  if (/^1?d20$/i.test(text)) return "normal";
  if (/^(adv|2d20kh1?)$/i.test(text)) return "advantage";
  if (/^(dis|2d20kl1?)$/i.test(text)) return "disadvantage";
}

/** Only additive dice terms, numeric prompts and an explicit set of sheet fields.
 * No interpolation of messages, arbitrary object paths, scripts or nested commands. */
export function parseDiceMacro(input: string): MacroPlan {
  if (typeof input !== "string" || !input.trim()) throw new Error("Enter a dice formula.");
  if (input.length > macroLimits.length) throw new Error("Dice formula cannot exceed 4096 characters.");
  const command = input.trim();
  const gmOnly = /^\/gmroll\s+/i.test(command);
  const formula = command.replace(/^\/(?:roll|r|gmroll)\s+/i, "").replace(/\s+/g, "")
    .replace(/@(str|dex|con|int|wis|cha)-mod(?=[+-]|$)/gi, "@abilities.$1.mod");
  const fields = new Map<string, MacroField>();
  const prompts = new Set<string>();
  const parts = formula.match(/[+-]?[^+-]+/g);
  if (!parts?.length || parts.join("") !== formula) throw new Error("Separate each dice term with one + or −.");
  const terms: MacroPlan["terms"] = parts.map((part) => {
    const sign = part.startsWith("-") ? -1 as const : 1 as const;
    const text = part.replace(/^[+-]/, "");
    if (!text.startsWith("@")) return { sign, text };
    if (text.startsWith("@ask.")) {
      const name = text.slice(5);
      if (!validName(name)) throw new Error("Use a short prompt name starting with a letter, such as @ask.attack_bonus.");
      prompts.add(name);
      if (prompts.size > macroLimits.prompts) throw new Error("Use at most six different prompts.");
      return { sign, text, prompt: name };
    }
    const field = fieldFor(text.slice(1));
    fields.set(field.path, field);
    return { sign, text, field };
  });
  // Validate limits and notation without rolling or substituting absent values at play time.
  const sample = terms.map(({ text, field, prompt, sign }, index) =>
    (sign === -1 ? "-" : index ? "+" : "") + (field || prompt ? "0" : text)).join("");
  const parsed = parseFormula(sample);
  if (parsed.length !== terms.length || parsed.some((term) => term.type === "binding")) throw new Error("Check the macro notation.");
  return {
    gmOnly, d20: terms[0]?.sign === 1 ? firstD20(terms[0].text) : undefined,
    fields: [...fields.values()], prompts: [...prompts], terms,
  };
}

function numericField(data: Record<string, unknown>, path: string): number | undefined {
  const [root, key] = path.split(".");
  if (!root || !Object.hasOwn(data, root)) return;
  let value = data[root];
  if (key) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, key)) return;
    value = (value as Record<string, unknown>)[key];
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || Math.abs(value) > macroLimits.input) return;
  // Generic Fantasy and the 5e SRD use the ability modifier for @attributes.*.
  return root === "attributes" ? Math.floor((value - 10) / 2) : value;
}

/** Enumerate supported numeric leaves on this actual sheet. No implicit defaults. */
export function macroSheetFields(data: Record<string, unknown>): Array<MacroField & { value: number }> {
  const paths = ["proficiencyBonus", "level"];
  for (const root of ["attributes", "aptitudes", "skills"]) {
    const group = Object.hasOwn(data, root) && data[root];
    if (!group || typeof group !== "object" || Array.isArray(group)) continue;
    for (const key of Object.keys(group)) if (validName(key)) paths.push(root + "." + key);
  }
  return paths.flatMap((path) => {
    const value = numericField(data, path);
    return value === undefined ? [] : [{ ...fieldFor(path), value }];
  });
}

/** Build the exact ordinary dice expression the server will record and verify. */
export function resolveDiceMacro(plan: MacroPlan, options: {
  data?: Record<string, unknown>;
  inputs?: readonly MacroInput[];
  d20?: MacroD20;
} = {}): { formula: string; fields: Array<MacroField & { value: number }> } {
  const inputs = new Map<string, number>();
  for (const input of options.inputs ?? []) {
    if (!input || !plan.prompts.includes(input.name) || inputs.has(input.name)) throw new Error("Check the prompt names.");
    if (!Number.isSafeInteger(input.value) || Math.abs(input.value) > macroLimits.input) {
      throw new Error("Prompt values must be whole numbers from −9999 through 9999.");
    }
    inputs.set(input.name, input.value);
  }
  if (inputs.size !== plan.prompts.length) throw new Error("Enter a value for each prompt.");
  const fields = plan.fields.map((field) => {
    const value = options.data && numericField(options.data, field.path);
    if (value === undefined) throw new Error(field.label + " is unavailable on this sheet. Choose another character or edit the macro.");
    return { ...field, value };
  });
  const style = options.d20;
  if (style !== undefined && (!plan.d20 || !["normal", "advantage", "disadvantage"].includes(style))) {
    throw new Error("Choose a roll mode for a leading d20.");
  }
  const formula = plan.terms.map(({ sign, text, field, prompt }, index) => {
    if (index === 0 && style && style !== plan.d20) return style === "normal" ? "1d20" : style === "advantage" ? "2d20kh1" : "2d20kl1";
    const value = field ? fields.find((item) => item.path === field.path)!.value : prompt ? inputs.get(prompt)! : undefined;
    if (value === undefined) return (sign === -1 ? "-" : index ? "+" : "") + text;
    const signed = value * sign;
    return (index && signed >= 0 ? "+" : "") + String(signed);
  }).join("");
  const parsed = parseFormula(formula);
  if (parsed.some((term) => term.type === "binding")) throw new Error("Unresolved character field.");
  return { formula, fields };
}
