import { checkDigitSpacing, parseFormula } from "./parser.js";
import { dicePerTermLimit } from "./pools.js";

export type MacroD20 = "normal" | "advantage" | "disadvantage";
export interface MacroInput { name: string; value: number }
export interface MacroField { path: string; label: string }
type MacroVariable = { prompt: string; field?: never } | { field: MacroField; prompt?: never };
type DiceSlot = MacroVariable & { max: number };
interface MacroDice { body: string; count?: DiceSlot; target?: DiceSlot }
export interface MacroPlan {
  gmOnly: boolean;
  d20?: MacroD20;
  fields: MacroField[];
  prompts: string[];
  terms: { sign: 1 | -1; text: string; field?: MacroField; prompt?: string; dice?: MacroDice }[];
}

export const macroLimits = { length: 4096, prompts: 6, input: 9999, name: 32, dice: dicePerTermLimit } as const;
const shortNames = new Map(Object.entries({
  str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma",
}));

function validName(name: string) {
  return /^[a-z][a-z0-9_]{0,31}$/i.test(name) && name !== "constructor" && name !== "prototype";
}

export function macroPromptName(label: string) {
  const name = label.trim().replace(/\s+/g, "_");
  return validName(name) ? name : undefined;
}

export function macroPromptRange(plan: MacroPlan, name: string) {
  let positive = false;
  let max: number = macroLimits.input;
  for (const { dice } of plan.terms) {
    if (!dice) continue;
    for (const slot of [dice.count, dice.target]) {
      if (slot?.prompt !== name) continue;
      positive = true;
      max = Math.min(max, slot.max);
    }
  }
  return { min: positive ? 1 : -macroLimits.input, max, initial: positive ? "" : "0" };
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

/** Braces can occupy only a whole die count or a whole inclusive target.
 * All other notation stays fixed. The ordinary parser validates the term. */
function variableDice(text: string, reference: (text: string) => MacroVariable): MacroDice {
  const count = /^\{(@[^{}]+)\}(?=d)/i.exec(text)?.[1];
  const target = /(?:>=|<=|≥|≤)\{(@[^{}]+)\}$/.exec(text)?.[1];
  const body = text.slice(count ? count.length + 2 : 0, target ? -target.length - 2 : undefined);
  if ((!count && !target) || /[{}@]/.test(body)) throw new Error("Use braces for a dice count or target, like {@ask.dice}d10>={@ask.target}.");
  const [die] = parseFormula((count ? "1" : "") + body + (target ? "1" : ""));
  if (die?.type !== "die") throw new Error("Use a variable count or target on dice.");
  return {
    body,
    count: count ? { ...reference(count), max: dicePerTermLimit } : undefined,
    target: target ? { ...reference(target), max: die.sides } : undefined,
  };
}

function renderDice(dice: MacroDice, resolve?: (variable: MacroVariable) => number) {
  function number(slot?: DiceSlot) {
    if (!slot) return "";
    if (!resolve) return "1";
    const value = resolve(slot);
    if (!Number.isSafeInteger(value) || value < 1 || value > slot.max) {
      const label = slot.field?.label ?? macroInputLabel(slot.prompt!);
      throw new Error(`${label} must be a whole number from 1 to ${slot.max}.`);
    }
    return String(value);
  }
  return number(dice.count) + dice.body + number(dice.target);
}

/** Only numeric positions can reference prompts and supported sheet fields. */
export function parseDiceMacro(input: string): MacroPlan {
  if (typeof input !== "string" || !input.trim()) throw new Error("Enter a dice formula.");
  if (input.length > macroLimits.length) throw new Error("Dice formula cannot exceed 4096 characters.");
  const command = input.trim();
  checkDigitSpacing(command);
  const gmOnly = /^\/gmroll\s+/i.test(command);
  const formula = command.replace(/^\/(?:roll|r|gmroll)\s+/i, "").replace(/\s+/g, "")
    .replace(/@(str|dex|con|int|wis|cha)-mod(?=[+}-]|$)/gi, "@abilities.$1.mod");
  const fields = new Map<string, MacroField>();
  const prompts = new Set<string>();
  const parts = formula.match(/[+-]?[^+-]+/g);
  if (!parts?.length || parts.join("") !== formula) throw new Error("Separate each dice term with one + or −.");
  function reference(text: string): MacroVariable {
    if (text.startsWith("@ask.")) {
      const name = text.slice(5);
      if (!validName(name)) throw new Error("Use a short prompt name starting with a letter, such as @ask.attack_bonus.");
      prompts.add(name);
      if (prompts.size > macroLimits.prompts) throw new Error("Use at most six different prompts.");
      return { prompt: name };
    }
    const field = fieldFor(text.slice(1));
    fields.set(field.path, field);
    return { field };
  }
  const terms: MacroPlan["terms"] = parts.map((part) => {
    const sign = part.startsWith("-") ? -1 as const : 1 as const;
    const text = part.replace(/^[+-]/, "");
    if (/[{}]/.test(text)) return { sign, text, dice: variableDice(text, reference) };
    return text.startsWith("@") ? { sign, text, ...reference(text) } : { sign, text };
  });
  // Validate limits and notation without rolling or substituting absent values at play time.
  const sample = terms.map(({ text, field, prompt, sign, dice }, index) =>
    (sign === -1 ? "-" : index ? "+" : "") + (dice ? renderDice(dice) : field || prompt ? "0" : text)).join("");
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
  const resolve = ({ field, prompt }: MacroVariable) => field ? fields.find((item) => item.path === field.path)!.value : inputs.get(prompt)!;
  const formula = plan.terms.map(({ sign, text, field, prompt, dice }, index) => {
    if (index === 0 && style && style !== plan.d20) return style === "normal" ? "1d20" : style === "advantage" ? "2d20kh1" : "2d20kl1";
    if (!field && !prompt) return (sign === -1 ? "-" : index ? "+" : "") + (dice ? renderDice(dice, resolve) : text);
    const value = resolve(field ? { field } : { prompt: prompt! });
    const signed = value * sign;
    return (index && signed >= 0 ? "+" : "") + String(signed);
  }).join("");
  const parsed = parseFormula(formula);
  if (parsed.some((term) => term.type === "binding")) throw new Error("Unresolved character field.");
  return { formula, fields };
}
