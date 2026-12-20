import type { Actor, Token, TokenSense, TokenSenseType } from "@open-tabletop/core";
import { isTokenVisionCone } from "@open-tabletop/core";

export type TokenVisionPatch = Partial<Pick<Token, "visionEnabled" | "visionRadius" | "senses">> & {
  brightVisionRadius?: number | null;
  dimVisionRadius?: number | null;
  visionCone?: Token["visionCone"] | null;
  expectedUpdatedAt?: string;
};

export const specialSenses = [
  { type: "darkvision", label: "Darkvision", feet: 60, help: "Sees in ordinary darkness." },
  { type: "blindsight", label: "Blindsight", feet: 10, help: "All directions, including magical darkness." },
  { type: "tremorsense", label: "Tremorsense", feet: 30, help: "All directions, including magical darkness." },
  { type: "truesight", label: "Truesight", feet: 60, help: "Sees through magical darkness in the field of view." },
] as const;

type Special = Exclude<TokenSenseType, "normal">;
type Ranges = Partial<Record<Special, string>>;
export interface SightDraft {
  enabled: boolean;
  normal: string;
  bright: string;
  senses: Ranges;
  angle: number;
  facing: number;
}

export function sightDraft(token: Token, pixels: number): SightDraft {
  const distance = (radius: number) => String(Number((radius / pixels).toFixed(4)));
  const senses: Ranges = {};
  let normal = token.dimVisionRadius ?? token.visionRadius;
  for (const sense of token.senses ?? []) {
    // Legacy typed "normal" extends the same ordinary range. Preserve the
    // underlying record until that specific field is edited.
    if (sense.type === "normal") normal = Math.max(normal, sense.range);
    else senses[sense.type] = distance(sense.range);
  }
  return {
    enabled: token.visionEnabled, normal: distance(normal), bright: distance(token.brightVisionRadius ?? 0), senses,
    angle: token.visionCone?.angle ?? 360, facing: token.visionCone?.facing ?? 0,
  };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Only explicit ranges on the linked sheet are candidates. Ranges on a
 * character or monster sheet are in feet. Gridless maps have no conversion. */
export function sheetSightRanges(actor: Actor): Ranges {
  const ranges: Ranges = {};
  const monster = record(record(actor.data.monster).statBlock);
  const sources = [actor.data.senses, monster.senses, record(actor.data.statBlock).senses];
  for (const { type } of specialSenses) {
    const expression = new RegExp("\\b" + type + "\\s*:?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:ft\\b|feet\\b|′|')", "i");
    let best = 0;
    for (const source of sources) {
      const field = record(source)[type];
      const raw = record(field);
      const units = raw.units ?? raw.unit ?? record(source).units;
      const value = typeof field === "number" ? field : raw.range;
      if (typeof value === "number" && Number.isFinite(value) && (!units || units === "ft" || units === "feet")) {
        best = Math.max(best, value);
      }
      for (const entry of Array.isArray(source) ? source : [source]) {
        if (typeof entry !== "string") continue;
        const match = expression.exec(entry);
        if (match) best = Math.max(best, Number(match[1]));
      }
    }
    if (best > 0 && best <= 1_000_000) ranges[type] = String(best);
  }
  return ranges;
}

export function tokenBrightVisionPatch(value: string): TokenVisionPatch | undefined {
  const radius = Number(value);
  if (!Number.isFinite(radius) || radius < 0) return;
  return { brightVisionRadius: radius > 0 ? radius : null };
}

export function tokenDimVisionPatch(value: string): TokenVisionPatch | undefined {
  const radius = Number(value);
  if (!Number.isFinite(radius) || radius < 0) return;
  return { visionRadius: radius, dimVisionRadius: radius > 0 ? radius : null };
}

export function applySightPatch(token: Token, patch: TokenVisionPatch): Token {
  const { expectedUpdatedAt: _revision, brightVisionRadius, dimVisionRadius, visionCone, ...values } = patch;
  return {
    ...token, ...values,
    ...(brightVisionRadius === undefined ? {} : { brightVisionRadius: brightVisionRadius ?? undefined }),
    ...(dimVisionRadius === undefined ? {} : { dimVisionRadius: dimVisionRadius ?? undefined }),
    ...(visionCone === undefined ? {} : { visionCone: visionCone ?? undefined }),
  };
}

export function sightPatch(token: Token, draft: SightDraft, pixels: number): { patch: TokenVisionPatch } | { error: string } {
  const initial = sightDraft(token, pixels);
  const patch: TokenVisionPatch = {};
  if (draft.enabled !== initial.enabled) patch.visionEnabled = draft.enabled;
  const dim = tokenDimVisionPatch(String(Number(draft.normal) * pixels));
  const bright = tokenBrightVisionPatch(String(Number(draft.bright) * pixels));
  if (!dim || !bright) return { error: "Ranges must be zero or greater." };
  if (draft.enabled && bright.brightVisionRadius && bright.brightVisionRadius >= dim.visionRadius!) {
    return { error: "The bright zone must be shorter than normal sight." };
  }
  if (draft.normal !== initial.normal) Object.assign(patch, dim);
  if (draft.bright !== initial.bright) Object.assign(patch, bright);
  const current = token.senses ?? [];
  const senses: TokenSense[] = draft.normal === initial.normal ? current.filter(({ type }) => type === "normal") : [];
  for (const { type, label } of specialSenses) {
    const text = draft.senses[type];
    if (text === undefined) continue;
    const unchanged = text === initial.senses[type] ? current.find((sense) => sense.type === type) : undefined;
    const range = unchanged?.range ?? Number(text) * pixels;
    if (!Number.isFinite(range) || range <= 0 || range > 1_000_000) return { error: "Choose a positive " + label + " range within one million map pixels." };
    senses.push({ type, range });
  }
  if (senses.length !== current.length || senses.some((sense) => !current.some((old) => old.type === sense.type && old.range === sense.range))) patch.senses = senses;
  if (draft.angle !== initial.angle || (draft.angle !== 360 && draft.facing !== initial.facing)) {
    const cone = { angle: draft.angle, facing: draft.facing };
    if (draft.angle !== 360 && !isTokenVisionCone(cone)) return { error: "Choose a valid field of view and direction." };
    patch.visionCone = draft.angle === 360 ? null : cone;
  }
  return { patch };
}
