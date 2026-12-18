import type { Scene, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActorConditionPicker } from "./actor-condition-picker.js";
import type { RulesCompendiumEntry } from "./actor-sheet-data.js";
import { BoardAuras } from "./board-auras.js";
import { auraOccupants, auraRim, auraShape, auraStyle, auraStyles, auraUnit, canShowAura, displayAuras } from "./token-auras.js";
import { listLabel, marker, parseAuras, parseMarkers, replaceAura } from "./token-markers.js";
import { TokenStatusEditor } from "./token-status-editor.js";

const scene = { id: "hall", width: 1000, height: 700, gridType: "square", gridSize: 50 } as Scene;
const aura = { id: "beacon", name: "Beacon", radius: 10, color: "#fbbf24" };
const source: Token = {
  id: "source", name: "Captain", sceneId: scene.id, x: 200, y: 200, width: 50, height: 50, rotation: 0, hidden: false,
  disposition: "friendly", locked: false, visionEnabled: false, visionRadius: 0, auras: [aura], metadata: {}, createdAt: "", updatedAt: "",
};
const neighbor = { ...source, id: "visitor", name: "Mira", x: 300, auras: [] };
const excluded: Token[] = [
  { ...source, id: "secret-hidden", name: "Secret marker", x: 250, hidden: true },
  { ...source, id: "secret-gm", name: "Secret trap", x: 250, layer: "gm" },
  { ...source, id: "secret-map", name: "Secret décor", x: 250, layer: "map" },
  { ...source, id: "secret-floor", name: "Secret floor", x: 250, sceneId: "cellar" },
];
const everyone = [source, neighbor, ...excluded];

describe("token aura geometry", () => {
  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("measures 5 ft per cell on %s maps", (gridType) => {
    const map = { ...scene, gridType };
    expect(auraUnit(map)).toBe("ft");
    expect(auraShape(map, source, 10)).toEqual({ x: 100, y: 100, width: 250, height: 250, rx: 125 });
    expect(auraShape({ ...map, gridSize: 25 }, source, 10)).toMatchObject({ x: 150, width: 150, rx: 75 });
  });

  it("uses scene pixels without calibration, from a point on a rectangular token footprint", () => {
    const map = { ...scene, gridType: "gridless" } as const;
    const large = { ...source, width: 150 };
    expect(auraUnit(map)).toBe("px");
    expect(auraShape(map, large, 10)).toEqual({ x: 190, y: 190, width: 170, height: 70, rx: 35 });
    expect(auraOccupants(map, large, aura, [
      { ...neighbor, id: "touching", x: 335 }, { ...neighbor, id: "outside", x: 336 },
      { ...neighbor, id: "corner", x: 335, y: 225 }, { ...neighbor, id: "side", x: 257, y: 235 },
    ]).map((token) => token.id)).toEqual(["touching", "side"]);
  });

  it("ignores hidden pieces, map art, GM layers, other floors and the source itself in all previews", () => {
    expect(auraOccupants(scene, source, aura, everyone)).toEqual([neighbor]);
    expect(auraOccupants(scene, source, { ...aura, radius: 5 }, everyone)).toEqual([]);
    for (const concealed of excluded) {
      expect(canShowAura(scene, concealed)).toBe(false);
      expect(auraOccupants(scene, concealed, aura, everyone)).toEqual([]);
      expect(displayAuras(scene, concealed)).toEqual([]);
    }
    const panel = renderToStaticMarkup(<TokenStatusEditor scene={scene} token={source} tokens={everyone}
      currentUserId="player" canEdit={false} update={vi.fn()} target={vi.fn()} />);
    expect(panel).toContain("Inside · 1 · Mira");
    expect(panel).toContain("Target 1");
    expect(panel).not.toMatch(/secret|Edit aura|Remove aura|Paste marker lists/i);
  });

  it("uses the moving frame for all circles, permits no color references and never renders a concealed source", () => {
    const html = renderToStaticMarkup(<BoardAuras scene={scene} tokens={everyone} selectedId={source.id}
      frame={(token) => ({ ...token, x: 300, width: 100 })} pixel={1} />);
    expect(html).toContain('data-aura-of="source"');
    expect(html).toContain('x="200" y="100" width="300" height="250" rx="125"');
    expect(html).toContain('stroke-dasharray="9 4"');
    expect(html).toContain("10 ft");
    expect(html).not.toContain("secret");
    expect(new Set(auraStyles.map((style) => style.pattern)).size).toBe(auraStyles.length);
    expect(auraStyle("url(#private)")).toEqual(auraStyles[0]);
    expect(auraStyle("#ABCDEF")).toMatchObject({ color: "#abcdef", name: "Custom" });
    const corrupt = { ...source, auras: [{ ...aura, radius: Infinity }, { ...aura, radius: -1 }] };
    expect(displayAuras(scene, corrupt)).toEqual([]);
  });

  it("avoids collisions between nearby measurements and the token name while drawing every outline", () => {
    const colors = ["#010203", "#fdfdfd", "#123456", "#38bdf8"];
    const crowded = { ...source, auras: [2, 10, 11, 15].map((radius, index) => ({ ...aura, radius, color: colors[index]! })) };
    const html = renderToStaticMarkup(<BoardAuras scene={scene} tokens={[crowded]} selectedId={source.id} frame={(token) => token} pixel={1} />);
    expect(html.match(/class="aura-edge"/g)).toHaveLength(4);
    expect(html.match(/class="aura-measure"/g)).toHaveLength(2);
    expect(html).toContain("10 ft");
    expect(html).toContain("15 ft");
    expect(auraRim(colors[0]!)).toBe("var(--color-white)");
    expect(auraRim(colors[1]!)).toBe("var(--color-black)");
  });
});

describe("map markers and rules conditions", () => {
  it("accepts legacy list syntax and non-Latin names without silently dropping duplicates or overflowing the list", () => {
    expect(parseMarkers(" Marked, Blessed ")).toEqual([{ id: "marked", name: "Marked" }, { id: "blessed", name: "Blessed" }]);
    expect(marker("生命").id).toMatch(/^u-[0-9a-f-]+$/);
    expect(parseAuras("Guardian Aura:15:#38bdf8; Light:5")).toEqual([
      { id: "guardian-aura", name: "Guardian Aura", radius: 15, color: "#38bdf8" }, { id: "light", name: "Light", radius: 5 }
    ]);
    expect(parseAuras(" ")).toEqual([]);
    expect(() => parseMarkers("Marked, marked")).toThrow("different name");
    expect(() => parseAuras("Light:3.5")).toThrow("form");
    expect(() => parseAuras("Light:5:url(#private)")).toThrow("form");
    expect(() => parseAuras(Array.from({ length: 11 }, (_, n) => "Ring" + n + ":1").join(";"))).toThrow("10 entries");
  });

  it("keeps stable identities when editing and refuses to replace a newer aura", () => {
    const other = { id: "other", name: "Other", radius: 1 };
    expect(replaceAura([other, aura], aura, { ...aura, name: "Beacon II", id: "new" })).toEqual([other, { ...aura, name: "Beacon II" }]);
    expect(() => replaceAura([{ ...aura, radius: 20 }], aura, other)).toThrow("changed");
    expect(() => replaceAura([aura], undefined, aura)).toThrow("different name");
  });

  it("round-trips punctuation and backslashes through bulk edits", () => {
    const name = "Ward: left\\right, north; gate";
    expect(parseMarkers(listLabel(name, ",") + ", Watch")).toEqual([marker(name), marker("Watch")]);
    expect(parseAuras(listLabel(name, ";") + ":15; Light:5")).toEqual([
      { ...marker(name), radius: 15 }, { ...marker("Light"), radius: 5 },
    ]);
  });

  it("offers conditions from the active rules catalog, excludes unrelated entries and preserves custom active statuses", () => {
    function entry(id: string, type = "condition", sourceKind = "bundled") {
      return { id, name: id, type, provenance: { sourceKind } } as RulesCompendiumEntry;
    }
    const html = renderToStaticMarkup(<ActorConditionPicker entries={[
      entry("jammed"), entry("locked-in"), entry("fake", "condition", "user"), entry("spell", "spell"),
    ]} active={["jammed", "custom"]} canUpdate={false} toggle={vi.fn()} />);
    expect(html).toContain("jammed");
    expect(html).toContain("locked-in");
    expect(html).toContain("Custom");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("disabled");
    expect(html).not.toMatch(/spell|Prone|fake/);
  });
});
