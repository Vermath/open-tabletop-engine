import { Check, ChevronDown, ChevronUp, Dices, Footprints, KeyRound, LockKeyhole, Shield, Swords } from "lucide-react";
import { useMemo, useState } from "react";
import type { Scene, Token } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { isVaultDemoActor, vaultDemoChecks } from "./ember-vault-actors.js";
import { vaultCrossing, vaultFrame, vaultObjective, vaultProgress, type VaultCheck } from "./vault-challenge.js";
import "./vault-guide.css";
import { t } from "./i18n.js";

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
  runWithFriends?(): void;
  showLog(): void;
  reportError(error: unknown): void;
}

export function VaultGuide({ adventure, snapshot, select, roll, move, openDoor, reset, runWithFriends, showLog, reportError }: VaultGuideProps) {
  const { collapsed, setCollapsed } = adventure;
  const [confirm, setConfirm] = useState<"reset" | "host">();
  const { scene, title, choices, misses, receipts, last, finished, door, party, hero, crossing } = adventure;
  const label = last ? last.hit ? t("{0} rolled {1} · Success", last.hero.name, last.total) : t("{0} rolled {1} · Miss", last.hero.name, last.total) : t("Two misses seal the vault");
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

  const heading = confirm === "host" ? t("Run this with friends")
    : confirm === "reset" ? t("Clear all local edits and start over?")
    : crossing ? receipts.length === 1 ? t("Cross the south gate") : t("Cross the upper hall") : t(title);
  function guidance() {
    if (confirm === "host") return t("Sign in to set up a fresh campaign. Your solo run stays local and ends when you continue.");
    if (confirm === "reset") return t("This only resets the demo in this tab.");
    if (!last) return t("Pick a hero to roll.");
    if (misses === 2) return t("Two misses sound the alarm. The vault seals and your party retreats.");
    if (finished) return last.hit ? t("The blue ward fades. Your party escapes with the key.")
      : t("The ward cracks with a bang. You escape with the key before the vault can seal.");
    const next = crossing ? t("Drag {0} through or use Move.", last.hero.name) : t("Switch heroes to lower the target by 3.");
    if (last.hit) return next;
    const cost = receipts.length === 1
      ? t("The lock gives with a clang. One more miss seals the vault.")
      : t("You slip past, but the sentry hears you. One more miss seals the vault.");
    return cost + " " + next;
  }
  return (
    <section className="vault-guide" aria-label={t("Ember key adventure")} data-collapsed={collapsed}>
      <div className="vault-guide-message" aria-live="polite" aria-atomic="true">
        <div className="vault-guide-eyebrow">
          {finished && misses < 2 ? <KeyRound size={14} /> : <Shield size={14} />}
          {collapsed ? t("The Ember Key") : label}
          {!collapsed && last && <span>{t("Misses {0}/2", misses)}</span>}
        </div>
        {!collapsed && <><strong>{heading}</strong><span>{guidance()}</span></>}
      </div>
      {!collapsed && <div className="vault-guide-actions">
        {confirm ? <>
          <button className="ghost-button" type="button" onClick={() => setConfirm(undefined)}>{t("Keep playing")}</button>
          {confirm === "host"
            ? <button className="primary-button" type="button" disabled={!runWithFriends} onClick={runWithFriends}>{t("Continue to setup")}</button>
            : <button className="primary-button" type="button" onClick={() => { setConfirm(undefined); reset(); }}>{t("Reset demo")}</button>}
        </> : finished ? <>
          <button type="button" className="ghost-button" onClick={showLog}>{t("See rolls")}</button>
          <button type="button" className={runWithFriends ? "ghost-button" : "primary-button"} onClick={() => setConfirm("reset")}>{t("Play again")}</button>
          {runWithFriends && <button type="button" className="primary-button" onClick={() => setConfirm("host")}>{t("Run this with friends")}</button>}
        </> : crossing && hero ? (
          <button className="primary-button" type="button" disabled={hero.locked} onClick={() => move([{ token: hero, position: crossing }]).catch(reportError)}>
            {hero.locked ? t("Unlock token to move") : t("Move {0}", last!.hero.name)}
          </button>
        ) : actions.length ? actions.map(({ choice, formula, portrait }) => (
          <button className="ghost-button vault-hero" type="button" key={choice.hero.id}
            onClick={() => attempt(choice, formula).catch(reportError)}>
            {portrait && <img alt="" src={portrait} draggable={false} />}
            <span>{choice.hero.name} · {t(choice.action)}</span>
            <small><Dices size={14} /> {t("{0} vs {1}", formula, choice.dc)}</small>
          </button>
        )) : <button type="button" className="ghost-button" onClick={() => setConfirm("reset")}>{t("Restore heroes")}</button>}
      </div>}
      <button type="button" className="ghost-button vault-guide-toggle" onClick={() => setCollapsed(value => !value)}
        aria-expanded={!collapsed} aria-label={collapsed ? t("Show adventure") : t("Hide adventure · Map tools")}>
        {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        <span>{collapsed ? t("Adventure") : t("Map tools")}</span>
      </button>
    </section>
  );
}
