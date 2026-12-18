import { Check, ChevronDown, ChevronUp, Dices, Footprints, KeyRound, LockKeyhole, Shield, Swords } from "lucide-react";
import { useMemo, useState } from "react";
import type { Scene, Token } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { isVaultDemoActor, vaultDemoChecks } from "./ember-vault-actors.js";
import { vaultCrossing, vaultFrame, vaultObjective, vaultProgress, type VaultCheck } from "./vault-challenge.js";
import "./vault-guide.css";

const markers = { gate: LockKeyhole, sentry: Swords, key: KeyRound, move: Footprints, sealed: LockKeyhole, recovered: Check };

function VaultMarker({ scene, objective }: { scene: Scene; objective: ReturnType<typeof vaultObjective> }) {
  const Icon = markers[objective.icon];
  return (
    <div className="vault-objective" aria-hidden="true" data-goal={objective.icon}>
      {objective.route && <svg width="100%" height="100%" viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="none">
        <polyline points={objective.route.map(({ x, y }) => x + "," + y).join(" ")} fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 7" vectorEffect="non-scaling-stroke" />
      </svg>}
      <span style={{ left: objective.at.x / scene.width * 100 + "%", top: objective.at.y / scene.height * 100 + "%" }}>
        <Icon size={18} />
      </span>
    </div>
  );
}

/** Keep the markers registered to the actual board through pan, zoom and scene changes. */
export function useVaultAdventure(scene: Scene | undefined, { tokens, rolls }: Pick<Snapshot, "tokens" | "rolls">) {
  const [collapsed, setCollapsed] = useState(false);
  return useMemo(() => {
    if (!scene) return;
    const progress = vaultProgress(rolls);
    const { receipts, choices, misses } = progress;
    const last = receipts.at(-1);
    const finished = choices.length === 0;
    const party = tokens.filter(token => token.sceneId === scene.id);
    const hero = party.find(token => token.id === last?.hero.id);
    const crossing = finished ? undefined : vaultCrossing(receipts.length, hero);
    const from = hero && { x: hero.x + hero.width / 2, y: hero.y + hero.height / 2 };
    const objective = vaultObjective(receipts.length, misses === 2, from, crossing);
    const overlay = <VaultMarker key={objective.icon} scene={scene} objective={objective} />;
    const frame = collapsed ? undefined : vaultFrame(objective, scene.width);
    return { scene, ...progress, last, finished, party, hero, crossing, overlay, frame, collapsed, setCollapsed };
  }, [scene, tokens, rolls, collapsed]);
}

interface VaultGuideProps {
  adventure: NonNullable<ReturnType<typeof useVaultAdventure>>;
  snapshot: Pick<Snapshot, "actors" | "assets">;
  select(id: string, actorId?: string): void;
  roll(formula: string, label: string): Promise<void>;
  move(changes: { token: Token; position: { x: number; y: number } }[]): Promise<unknown>;
  openDoor(door: Scene["walls"][number]): Promise<void>;
  reset(): void;
  showLog(): void;
  reportError(error: unknown): void;
}

export function VaultGuide({ adventure, snapshot, select, roll, move, openDoor, reset, showLog, reportError }: VaultGuideProps) {
  const { collapsed, setCollapsed } = adventure;
  const [confirm, setConfirm] = useState(false);
  const { scene, title, choices, misses, receipts, last, finished, door, party, hero, crossing } = adventure;
  const label = last ? `${last.hero.name} rolled ${last.total} · ${last.hit ? "Success" : "Miss"}` : "Two misses seal the vault";
  const actions = choices.flatMap(choice => {
    const token = party.find(item => item.id === choice.hero.id);
    const actor = snapshot.actors.find(item => item.id === token?.actorId);
    if (!isVaultDemoActor(actor)) return [];
    const check = vaultDemoChecks(actor).find(item => item.id === choice.hero.check);
    const portrait = snapshot.assets.find(asset => asset.id === actor.imageAssetId)?.url;
    return check ? [{ choice, formula: check.formula, portrait }] : [];
  });

  async function attempt(choice: VaultCheck, formula: string) {
    select(choice.hero.id);
    await roll(formula, choice.label);
    const wall = scene.walls.find(item => item.kind === "door" && item.id === door);
    if (wall && !wall.open && !wall.locked) await openDoor(wall);
  }

  const ending = misses === 2 ? "The alarm wakes the vault. The party retreats." : "The blue ward fades. Your party escapes with the key.";
  const heading = confirm ? "Clear all local edits and start over?" : crossing ? "Cross the " + (receipts.length === 1 ? "south gate" : "upper hall") : title;
  const hint = confirm ? "This only resets the demo in this tab."
    : finished ? ending
    : crossing ? `Drag ${last!.hero.name} through or use Move.`
    : last ? "Switch heroes to lower the target by 3." : "Pick a hero to roll.";
  return (
    <section className="vault-guide" aria-label="Ember key adventure" data-collapsed={collapsed}>
      <div className="vault-guide-message" aria-live="polite" aria-atomic="true">
        <div className="vault-guide-eyebrow">
          {finished && misses < 2 ? <KeyRound size={14} /> : <Shield size={14} />}
          {collapsed ? "The Ember Key" : label}
          {!collapsed && last && <span>Misses {misses}/2</span>}
        </div>
        {!collapsed && <><strong>{heading}</strong><span>{hint}</span></>}
      </div>
      {!collapsed && <div className="vault-guide-actions">
        {confirm ? <>
          <button className="ghost-button" type="button" onClick={() => setConfirm(false)}>Keep playing</button>
          <button className="primary-button" type="button" onClick={() => { setConfirm(false); reset(); }}>Reset demo</button>
        </> : finished ? <>
          <button type="button" className="ghost-button" onClick={showLog}>See rolls</button>
          <button type="button" className="primary-button" onClick={() => setConfirm(true)}>Play again</button>
        </> : crossing && hero ? (
          <button className="primary-button" type="button" disabled={hero.locked} onClick={() => move([{ token: hero, position: crossing }]).catch(reportError)}>
            {hero.locked ? "Unlock token to move" : "Move " + last!.hero.name}
          </button>
        ) : actions.length ? actions.map(({ choice, formula, portrait }) => (
          <button className="ghost-button vault-hero" type="button" key={choice.hero.id}
            onClick={() => attempt(choice, formula).catch(reportError)}>
            {portrait && <img alt="" src={portrait} draggable={false} />}
            <span>{choice.hero.name} · {choice.action}</span>
            <small><Dices size={14} /> {formula} vs {choice.dc}</small>
          </button>
        )) : <button type="button" className="ghost-button" onClick={() => setConfirm(true)}>Restore heroes</button>}
      </div>}
      <button type="button" className="ghost-button vault-guide-toggle" onClick={() => setCollapsed(value => !value)}
        aria-expanded={!collapsed} aria-label={collapsed ? "Show adventure" : "Hide adventure · Map tools"}>
        {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        <span>{collapsed ? "Adventure" : "Map tools"}</span>
      </button>
    </section>
  );
}
