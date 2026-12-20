import {
  encounterPlacementLimit, encounterRoster, encounterSlotClear, gridCellAt, gridMetrics, sceneGridSize,
  type Actor, type Encounter, type EncounterMonsterPlacementBatchInput, type EncounterMonsterPlacementDraft,
  type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";

export interface Formation {
  shape: "block" | "rank" | "column";
  anchor: VisionPoint;
  layer: "player" | "gm";
}

export const defaultFormation: Formation = { shape: "block", anchor: { x: 0.5, y: 0.5 }, layer: "player" };

export interface EncounterStagingPlan {
  sceneId: string;
  input: EncounterMonsterPlacementBatchInput;
  placed: Token[];
  excluded: number;
  recovering?: boolean;
  problem?: string;
}

type Slot = Pick<Token, "x" | "y" | "width" | "height">;

/** Visit a bounded region of the actual scene lattice, with the most suitable
 * cells for a formation first. Gridless scenes keep room for every full slot. */
function formationSlots(scene: Scene, tokens: Token[], formation: Formation, count: number): Slot[] {
  if (!count) return [];
  const size = sceneGridSize(scene);
  const point = { x: scene.width * formation.anchor.x, y: scene.height * formation.anchor.y };
  const grid = scene.gridType === "gridless"
    ? { ...scene, gridOrigin: { x: (scene.width % size) / 2, y: (scene.height % size) / 2 } } : scene;
  const { center, q, r } = gridMetrics(grid);
  const start = gridCellAt(grid, point);
  // An even-sized board puts its midpoint between two cells. Pick one lane
  // before scoring a row or column so it stays a single line when space allows.
  if (formation.shape === "column") point.x = center.x + q.x * start.q + r.x * start.r;
  if (formation.shape === "rank") point.y = center.y + q.y * start.q + r.y * start.r;
  const radius = Math.min(112, Math.ceil(2 * Math.max(scene.width, scene.height) / size) + 1);
  const candidates: Array<{ x: number; y: number; distance: number }> = [];
  const stretch = Math.max(3, count);
  for (let column = -radius; column <= radius; column++) {
    const i = start.q + column;
    for (let row = -radius; row <= radius; row++) {
      const j = start.r + row;
      const x = center.x + i * q.x + j * r.x - size / 2;
      const y = center.y + i * q.y + j * r.y - size / 2;
      if (x < -1e-7 || y < -1e-7 || x + size > scene.width + 1e-7 || y + size > scene.height + 1e-7) continue;
      const dx = (x + size / 2 - point.x) * (formation.shape === "column" ? stretch : 1);
      const dy = (y + size / 2 - point.y) * (formation.shape === "rank" ? stretch : 1);
      candidates.push({ x: Math.max(0, x), y: Math.max(0, y), distance: dx * dx + dy * dy });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
  const slots: Slot[] = [];
  const occupied: Slot[] = tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const limit = Math.max(100, Math.floor(1_000_000 / (1 + occupied.length + scene.walls.length + count)));
  for (const { x, y } of candidates.slice(0, limit)) {
    const slot = { x, y, width: size, height: size };
    if (!encounterSlotClear(scene, slot, occupied)) continue;
    occupied.push(slot);
    slots.push(slot);
    if (slots.length === count) break;
  }
  return slots.sort((a, b) => a.y - b.y || a.x - b.x);
}

export function planEncounterStaging(
  scene: Scene, encounter: Encounter, tokens: Token[], actors: Actor[], names: ReadonlyMap<string, string>,
  formation: Formation, pending?: EncounterMonsterPlacementBatchInput,
): EncounterStagingPlan {
  const { placed, missing, excluded } = encounterRoster(scene, encounter, tokens, actors);
  const systemId = encounter.systemId ?? "";
  const input = {
    encounterId: encounter.id, expectedEncounterUpdatedAt: encounter.updatedAt, systemId,
    expectedUpdatedAt: scene.updatedAt, placements: [] as EncounterMonsterPlacementDraft[],
  };
  const plan: EncounterStagingPlan = { sceneId: scene.id, input, placed, excluded };
  if (scene.campaignId !== encounter.campaignId || systemId !== "dnd-5e-srd" || !encounter.threats?.length ||
      encounter.threats.some(({ id, count }) => !names.has(id) || !Number.isInteger(count) || count < 1 || count > 99)) {
    return { ...plan, problem: "Reopen a saved D&D SRD threat roster for this campaign." };
  }
  if (pending?.encounterId === encounter.id && pending.systemId === systemId) {
    return { ...plan, recovering: true, input: pending };
  }
  const count = missing.reduce((sum, threat) => sum + threat.count, 0);
  if (count > encounterPlacementLimit) {
    return { ...plan, problem: "Save a smaller roster. One formation can place up to " + encounterPlacementLimit + " missing monsters." };
  }
  const slots = formationSlots(scene, tokens, formation, count);
  if (slots.length < count) {
    return { ...plan, problem: "Found " + slots.length + " clear spots near this mark for " + count + " monsters. Move the mark, clear space or save a smaller group." };
  }
  const used = new Set(tokens.filter((token) => token.sceneId === scene.id).map((token) => token.name));
  for (const threat of missing) {
    const label = names.get(threat.id)!;
    const total = encounter.threats.find(({ id }) => id === threat.id)!.count;
    let number = 1;
    for (let i = 0; i < threat.count; i++) {
      let name = label;
      if (total > 1 || used.has(name)) {
        do { name = label.slice(0, 150) + " " + number++; } while (used.has(name));
      }
      used.add(name);
      input.placements.push({
        ...slots[input.placements.length]!, threatId: threat.id, name, layer: formation.layer, disposition: "hostile",
      });
    }
  }
  return plan;
}

export async function prepareEncounterCombatants(
  plan: EncounterStagingPlan, place: () => Promise<Token[]>, stillCurrent: () => boolean,
): Promise<Token[] | undefined> {
  if (!stillCurrent()) return undefined;
  if (plan.problem || plan.recovering) throw new Error(plan.problem ?? "Recover the earlier placement before launching combat.");
  const count = plan.input.placements.length;
  const additions = count ? await place() : [];
  if (!stillCurrent()) return undefined;
  if (additions.length !== count) throw new Error("Encounter placement was incomplete. Reopen the encounter to review the scene.");
  return [...plan.placed, ...additions];
}
