import type { Scene, Token, TokenAura } from "@open-tabletop/core";

export type AuraMap = Pick<Scene, "id" | "width" | "height" | "gridType" | "gridSize">;
export type AuraFrame = Pick<Token, "x" | "y" | "width" | "height">;

export const auraStyles = [
  { name: "Sky", color: "#38bdf8", pattern: "" },
  { name: "Amber", color: "#fbbf24", pattern: "9 4" },
  { name: "Mint", color: "#34d399", pattern: "2 5" },
  { name: "Orchid", color: "#e879f9", pattern: "8 5 2 5" },
  { name: "Rose", color: "#fb7185", pattern: "11 5 2 4 2 5" },
] as const;
export const maxAuras = 10;

export function auraStyle(source?: string) {
  // The color is player-authored and can originate in an older archive.
  // Only paint a validated hex color, never a CSS expression or SVG reference.
  const color = typeof source === "string" ? source.toLowerCase() : undefined;
  if (!color || !/^#[0-9a-f]{6}$/.test(color)) return auraStyles[0];
  return auraStyles.find((style) => style.color === color) ?? { name: "Custom", color, pattern: "5 5" };
}

/** Choose the higher contrast neutral rim for a validated stroke. */
export function auraRim(color: string) {
  const linear = (index: number) => {
    const channel = parseInt(color.slice(index, index + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  };
  const luminance = .2126 * linear(1) + .7152 * linear(3) + .0722 * linear(5);
  return luminance < .179 ? "var(--color-white)" : "var(--color-black)";
}

export function auraUnit(scene?: AuraMap) {
  return scene && scene.gridType !== "gridless" && scene.gridSize > 0 ? "ft" : "px";
}

/** Start with the viewer's server projection. Never add GM, hidden, map or other-floor pieces to a preview. */
export function canShowAura(scene: AuraMap, token: Token) {
  return token.sceneId === scene.id && !token.hidden && (token.layer ?? "player") === "player" &&
    token.width > 0 && token.height > 0 && [token.x, token.y, token.width, token.height].every(Number.isFinite);
}

export function displayAuras(scene: AuraMap, token: Token) {
  if (!canShowAura(scene, token) || !Array.isArray(token.auras)) return [];
  return token.auras.slice(0, maxAuras).filter((aura) => aura && typeof aura.name === "string" &&
    Number.isSafeInteger(aura.radius) && aura.radius >= 0);
}

export function auraLabel(scene: AuraMap, aura: TokenAura) {
  return aura.name + ", " + aura.radius + " " + auraUnit(scene);
}

/** Expand the round token footprint by a map distance. A non-square footprint
 * becomes a capsule. The same boundary drives the board and target preview. */
export function auraShape(scene: AuraMap, frame: AuraFrame, radius: number) {
  const scale = auraUnit(scene) === "ft" ? scene.gridSize / 5 : 1;
  // Larger values already contain the entire board. Bound the SVG geometry.
  const distance = Math.min(radius * scale, Math.hypot(scene.width, scene.height) + Math.max(frame.width, frame.height));
  return {
    x: frame.x - distance,
    y: frame.y - distance,
    width: frame.width + distance * 2,
    height: frame.height + distance * 2,
    rx: Math.min(frame.width, frame.height) / 2 + distance,
  };
}

export function auraOccupants(scene: AuraMap, source: Token, aura: TokenAura, tokens: readonly Token[]) {
  if (!canShowAura(scene, source) || !Number.isSafeInteger(aura.radius) || aura.radius < 0) return [];
  const { x, y, width, height, rx } = auraShape(scene, source, aura.radius);
  return tokens.filter((token) => {
    if (token.id === source.id || !canShowAura(scene, token)) return false;
    const cx = token.x + token.width / 2;
    const cy = token.y + token.height / 2;
    if (cx < 0 || cy < 0 || cx > scene.width || cy > scene.height) return false;
    const dx = Math.max(0, x + rx - cx, cx - (x + width - rx));
    const dy = Math.max(0, y + rx - cy, cy - (y + height - rx));
    return dx * dx + dy * dy <= rx * rx + 1e-6;
  });
}
