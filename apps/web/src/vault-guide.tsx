import { ChevronDown, ChevronUp, Dices, KeyRound, Shield } from "lucide-react";
import { useState } from "react";
import type { Scene, Token } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { isVaultDemoActor, vaultDemoChecks } from "./ember-vault-actors.js";
import { vaultCrossing, vaultProgress, type VaultCheck } from "./vault-challenge.js";
import "./vault-guide.css";

interface VaultGuideProps {
  scene: Scene;
  snapshot: Pick<Snapshot, "actors" | "tokens" | "rolls">;
  roll(formula: string, label: string): Promise<void>;
  move(changes: { token: Token; position: { x: number; y: number } }[]): Promise<unknown>;
  openDoor(door: Scene["walls"][number]): Promise<void>;
  reset(): void;
  showLog(): void;
  reportError(error: unknown): void;
}

export function VaultGuide({ scene, snapshot, roll, move, openDoor, reset, showLog, reportError }: VaultGuideProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { title, choices, misses, receipts, door } = vaultProgress(snapshot.rolls);
  const last = receipts.at(-1);
  const finished = !choices.length;
  const party = snapshot.tokens.filter(token => token.sceneId === scene.id);
  const hero = party.find(token => token.id === last?.hero.id);
  const crossing = !finished && vaultCrossing(receipts.length, hero);
  const label = last ? `${last.hero.name} rolled ${last.total} · ${last.hit ? "Success" : "Miss"}` : "Two misses seal the vault";
  const actions = choices.flatMap(choice => {
    const token = party.find(item => item.id === choice.hero.id);
    const actor = snapshot.actors.find(item => item.id === token?.actorId);
    if (!isVaultDemoActor(actor)) return [];
    const check = vaultDemoChecks(actor).find(item => item.id === choice.hero.check);
    return check ? [{ choice, formula: check.formula }] : [];
  });

  async function attempt(choice: VaultCheck, formula: string) {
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
        ) : actions.length ? actions.map(({ choice, formula }) => (
          <button className="ghost-button" type="button" key={choice.hero.id}
            onClick={() => attempt(choice, formula).catch(reportError)}>
            <span>{choice.hero.name} · {choice.action}</span>
            <small><Dices size={14} /> {formula} vs {choice.dc}</small>
          </button>
        )) : <button type="button" className="ghost-button" onClick={() => setConfirm(true)}>Restore heroes</button>}
      </div>}
      <button type="button" className="icon-button" onClick={() => setCollapsed(value => !value)}
        aria-expanded={!collapsed} aria-label={collapsed ? "Show adventure" : "Hide adventure"}>
        {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
    </section>
  );
}
