import {
  closeDistance, walkedScene, type Actor, type ApproachStep, type AttackApproach, type Combat, type CombatAction, type Item, type MapAsset,
  type PermissionName, type Scene, type Token, type VisionSnapshot,
} from "@open-tabletop/core";
import type { CombatZone, MonsterPilotStyle } from "@open-tabletop/api-contracts";
import { Bot, Check, ChevronRight, Dices, Footprints, Hand, Swords, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActorVitals, lookIcons, ReadyActions, readyActions, type ReadyAction } from "./action-bar.js";
import { actionPreviewContinuationMetadata, actionPreviewContinuationTickets } from "./action-preview-state.js";
import { pendingActionReceipt } from "./action-receipt.js";
import type { CommittedActorActionResponse } from "./actor-action-review.js";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import type { TokenMovePersistenceChange } from "./board-token-geometry.js";
import {
  currentTurn, fallen, movementLeft, pickTarget, turnAttacks, turnSpent, turnTargets, type Turn, type TurnAttack, type TurnTarget,
} from "./combat-turn.js";
import { useHotbarSheets } from "./hotbar-actor-sheets.js";
import { t } from "./i18n.js";
import { defenseForSeat } from "./strike-defense-access.js";
import { weaponStrikeOption } from "./weapon-strike.js";
import type { ActorActionCommitOptions } from "./workspace-types.js";
import "./combat-dock.css";

export interface CombatDockProps {
  combat: Combat;
  scene: Scene;
  /** Areas of spells that slow walkers down. */
  zones?: readonly CombatZone[];
  tokens: Token[];
  actors: Actor[];
  items: Item[];
  assets: readonly MapAsset[];
  vision?: VisionSnapshot;
  userId: string;
  permissions: readonly PermissionName[];
  selectedTokenId?: string;
  onSelectToken(id: string): void;
  onOpenActor(id: string): void;
  onOpenTracker(): void;
  onMove(changes: TokenMovePersistenceChange[]): Promise<unknown>;
  onAct(rollId: string, options: ActorActionCommitOptions, actor: Actor): Promise<CommittedActorActionResponse | undefined>;
  onEndTurn(combat: Combat): Promise<void>;
  onPilot(combat: Combat, enabled: boolean, style?: MonsterPilotStyle): Promise<void>;
  onConfirm(combat: Combat, action: CombatAction): Promise<void>;
  onReject(combat: Combat, action: CombatAction): Promise<void>;
  onError(error: unknown): void;
}

type Run = (work: () => Promise<unknown>) => void;

/** Everything a turn needs, under the map: who to hit, how far to walk, and End turn. */
export default function CombatDock({ zones, ...rest }: CombatDockProps) {
  // Measure the same ground as the host does, or it turns the move down.
  const ground = useMemo(() => walkedScene(rest.scene, zones, rest.tokens), [rest.scene, zones, rest.tokens]);
  const props = { ...rest, scene: ground };
  const { combat, scene, tokens, actors, permissions, userId } = props;
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const run: Run = (work) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    void work().catch(props.onError).finally(() => { working.current = false; setBusy(false); });
  };
  const turn = currentTurn(combat, scene, tokens, actors, { userId, permissions });
  const [covering, setCovering] = useState<string>();
  const manages = permissions.includes("combat.manage") && permissions.includes("actor.update");
  const mine = turn && permissions.includes("token.move") && permissions.includes("dice.roll") && (turn.who === "me" || (turn.who === "player" && covering === turn.key));
  const pending = combat.actions?.filter((row) => row.status === "pending_gm" && row.expectedCombatUpdatedAt === combat.updatedAt).at(-1);
  const pilot = combat.monsterPilot;
  // The AI settles players' attacks itself, so there is nothing to press.
  const review = pending && !(pilot && !pilot.problem) ? pending : undefined;
  const playing = turn?.who === "ai" && manages, stopped = manages && pilot?.problem;
  if (!mine && !review && !playing && !stopped && turn?.who !== "player") return null;
  return <section className="combat-dock" aria-label={t("Current turn")} data-turn={mine ? true : undefined}>
    {stopped && <div className="combat-dock-note" role="alert">
      <Bot size={18} aria-hidden="true" /><p><strong>{t("The AI stopped playing the monsters.")}</strong> {stopped}</p>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => run(() => props.onPilot(combat, false))}>{t("I’ll play them")}</button>
      <button type="button" className="primary-button" disabled={busy} onClick={() => run(() => props.onPilot(combat, true, pilot!.style))}>{t("Resume")}</button>
    </div>}
    {review && <PendingReview {...{ combat, manages, busy, run }} action={review} actors={actors} userId={userId}
      onConfirm={props.onConfirm} onReject={props.onReject} onOpenTracker={props.onOpenTracker} />}
    {playing && <div className="combat-dock-note" role="status">
      <Bot size={18} aria-hidden="true" /><p>{t("The AI is playing {0}.", turn!.token.name)}</p>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => run(() => props.onPilot(combat, false))}><Hand size={15} aria-hidden="true" /> {t("Take over")}</button>
    </div>}
    {turn?.who === "player" && !mine && <div className="combat-dock-note">
      <p>{t("Waiting for {0}.", turn.token.name)}</p>
      <button type="button" className="ghost-button combat-play-turn" disabled={busy} onClick={() => { setCovering(turn.key); props.onSelectToken(turn.token.id); }}>{t("Play this turn")}</button>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => run(() => props.onEndTurn(combat))}>{t("End turn")}</button>
    </div>}
    {mine && <TurnControls key={turn.key} {...props} turn={turn} busy={busy} run={run} waiting={Boolean(pending)} />}
  </section>;
}

function PendingReview({ combat, action, actors, userId, manages, busy, run, onConfirm, onReject, onOpenTracker }: Pick<CombatDockProps, "combat" | "actors" | "userId" | "onConfirm" | "onReject" | "onOpenTracker"> & {
  action: CombatAction; manages: boolean; busy: boolean; run: Run;
}) {
  const defense = defenseForSeat(action, actors, userId, manages);
  if (defense && !defense.choice) return <div className="combat-dock-note" data-review>
    <p>{t("{0} can still defend.", actors.find((row) => row.id === defense.actorId)?.name ?? t("The target"))}</p>
    <button type="button" className="ghost-button" onClick={onOpenTracker}>{t("Choose a defense")}</button>
  </div>;
  if (!manages) return <div className="combat-dock-note" role="status"><p>{t("Waiting for the GM to confirm {0}.", action.actionLabel)}</p></div>;
  const receipt = pendingActionReceipt(action);
  const strike = receipt?.strike;
  const summary = strike ? [strike.target, strike.outcome, strike.amount].filter(Boolean).join(" · ") : receipt?.health[0] ?? action.resultSummary;
  return <div className="combat-dock-note" data-review role="status">
    <p><strong>{action.actorName}: {action.actionLabel}</strong>{summary && <> · {summary}</>}</p>
    <button type="button" className="ghost-button" disabled={busy} onClick={() => run(() => onReject(combat, action))}><X size={15} aria-hidden="true" /> {t("Reject")}</button>
    <button type="button" className="primary-button" disabled={busy} onClick={() => run(() => onConfirm(combat, action))}><Check size={15} aria-hidden="true" /> {t("Confirm")}</button>
  </div>;
}

function reachText({ approach, ranges }: TurnAttack, target: TurnTarget | undefined) {
  if (!ranges.length || !target) return;
  if (!approach) return t("Too far, {0} ft", String(target.feet));
  if (approach.move) return t("Move {0} ft and attack", String(Math.round(approach.move.plan.cost)));
  if (approach.longRange) return t("Long range, {0} ft", String(approach.distanceFt));
  if (approach.crowded) return t("Foe beside you");
  return t("In range, {0} ft", String(approach.distanceFt));
}

function TurnControls(props: CombatDockProps & { turn: Turn; busy: boolean; run: Run; waiting: boolean }) {
  const { combat, scene, tokens, actors, items, assets, userId, permissions, turn, busy, run, waiting } = props;
  const { token, actor } = turn;
  const [picked, setPicked] = useState<string>();
  const [wantsDash, setDash] = useState(false);
  const [risk, setRisk] = useState<string>();
  const sheets = useHotbarSheets([actor], items, new Set([actor.id]));
  const loaded = sheets.resultFor(actor.id);
  const sheet = loaded?.sheet;
  const rolls: ActorSheetQuickRoll[] = sheet && !sheet.kind ? sheet.quickRolls : [];
  const own = useMemo(() => items.filter((row) => row.actorId === actor.id), [items, actor.id]);
  const actions = useMemo(() => readyActions(actor, own, sheet, permissions.includes("chat.write")), [actor, own, sheet, permissions]);
  const down = useMemo(() => fallen(combat, tokens, actors), [combat, tokens, actors]);
  const targets = useMemo(() => turnTargets(scene, token, tokens, down), [scene, token, tokens, down]);
  // Tapping a creature on the map picks it, too.
  useEffect(() => { if (props.selectedTokenId && props.selectedTokenId !== token.id) setPicked(props.selectedTokenId); }, [props.selectedTokenId, token.id]);
  const target = pickTarget(targets, userId, picked);
  const managesMap = permissions.includes("token.update") || permissions.includes("scene.update");
  const vision = managesMap || props.vision?.sceneId !== scene.id ? undefined : props.vision;
  const { speed, left, dashing: dash, canDash, dashTookAction } = movementLeft(combat, scene, token, actor, wantsDash);
  const spent = turnSpent(actor, combat);
  const ranInstead = dashTookAction && !spent.attacksLeft, actionGone = spent.action || ranInstead;
  const attacks = useMemo(() => turnAttacks({ scene, token, actor, target: target?.foe ? target.token : undefined, tokens, items: own, actions, rolls, left, down, vision }),
    [scene, token, actor, target?.token, target?.foe, tokens, own, actions, rolls, left, down, vision]);
  const gridless = scene.gridType === "gridless";
  const stuck = !gridless && Boolean(target?.foe) && left > 0 && attacks.some((row) => row.ranges.length) && attacks.every((row) => row.ranges.length && (!row.approach || (row.approach.move && ranInstead && !row.action.bonus)));
  const closer = useMemo(() => stuck && target ? closeDistance(scene, token, target.token, { budget: left, tokens, down, ...(vision && { vision }) }) : undefined,
    [stuck, scene, token, target?.token, left, tokens, down, vision]);
  const others = actions.filter((row) => !attacks.some(({ action }) => action === row));
  const linked = actor.systemId === "dnd-5e-srd";
  const manages = permissions.includes("combat.manage") && permissions.includes("actor.update");

  // Handlers outlive the render that made them, and every step needs the newest records.
  const latest = useRef(props);
  latest.current = props;
  async function settled<T>(read: () => T | undefined): Promise<T | undefined> {
    for (const end = Date.now() + 4_000; ; await new Promise((resolve) => window.setTimeout(resolve, 25))) {
      const value = read();
      if (value !== undefined || Date.now() > end) return value;
    }
  }
  const actorNow = () => latest.current.actors.find((row) => row.id === actor.id) ?? actor;
  const tokenNow = (id: string) => latest.current.tokens.find((row) => row.id === id);

  async function walk(step: ApproachStep) {
    await props.onMove([{ token, position: step.position, review: { expectedSceneUpdatedAt: scene.updatedAt, movementPlan: step.plan } }]);
    return Boolean(await settled(() => {
      const now = tokenNow(token.id);
      return now && now.updatedAt !== token.updatedAt && Math.abs(now.x - step.position.x) < 1 && Math.abs(now.y - step.position.y) < 1 ? true : undefined;
    }));
  }

  /** Asks once before walking out of somebody's reach. */
  function careful(id: string, step: ApproachStep | undefined, work: () => Promise<unknown>) {
    if (step?.reactions.length && risk !== id) return setRisk(id);
    setRisk(undefined);
    run(work);
  }

  async function followUp(rollId: string, targetActorId: string, continuationId: string) {
    await props.onAct(rollId, { targetActorId, continuationId, applyEffect: true, consumeResources: true, oneStep: true }, actorNow());
  }

  async function attack({ action, approach, measured }: { action: ReadyAction; approach?: AttackApproach; measured: boolean }, foe: Token) {
    if (approach?.move && !await walk(approach.move)) return;
    const now = latest.current;
    const from = tokenNow(token.id), to = tokenNow(foe.id), who = actorNow();
    const other = to && now.actors.find((row) => row.id === to.actorId);
    const roll = rolls.find((row) => row.id === action.rollId);
    if (!from || !to || !other || !roll) return;
    const weaponTargeting = measured && approach ? {
      sceneId: now.scene.id, sourceTokenId: from.id, targetTokenId: to.id, mode: approach.range.mode,
      expectedSceneUpdatedAt: now.scene.updatedAt, expectedSourceUpdatedAt: from.updatedAt, expectedTargetUpdatedAt: to.updatedAt,
    } : undefined;
    const options: ActorActionCommitOptions = { targetActorId: other.id, consumeResources: true, oneStep: true, ...(weaponTargeting && { weaponTargeting }) };
    // Without D&D's link from a hit to its damage, the two are separate presses.
    if (!linked) return props.onAct(action.rollId, options, who);
    // One press rolls to hit and deals the damage when the rules allow it.
    if (weaponStrikeOption(who, other, now.combat, roll, own, rolls)) return props.onAct(action.rollId, { ...options, strike: true }, who);
    const used = await props.onAct(action.rollId, { ...options, applyEffect: true }, who);
    if (!used || used.combatAction?.status === "pending_gm" || !action.damage) return;
    const { continuationId, criticalOutcomes } = actionPreviewContinuationMetadata(used.resolution);
    if (!continuationId || criticalOutcomes[0]?.outcome === "miss" || criticalOutcomes[0]?.outcome === "unresolved") return;
    await settled(() => actorNow().updatedAt !== who.updatedAt ? true : undefined);
    await followUp(action.damage.rollId, other.id, continuationId);
  }

  /** Damage after an attack that landed. Somebody who can't change the target leaves the total for the GM. */
  const damageOnly = (rollId: string, targetActorId: string) =>
    props.onAct(rollId, { targetActorId, consumeResources: true, oneStep: true, ...(manages && { applyEffect: true }) }, actor);

  function other(rollId: string) {
    const action = others.find((row) => row.rollId === rollId)!;
    const facts = rolls.find((row) => row.id === rollId)?.metadata;
    const offensive = facts?.effectKind === "damage" || rollId.endsWith("-damage");
    const friend = target && !target.foe ? target.token.actorId : undefined;
    const targetActorId = action.look === "heal" ? friend ?? actor.id : offensive && String(facts?.range ?? "").toLowerCase() !== "self" ? target?.token.actorId : undefined;
    run(() => props.onAct(rollId, { targetActorId, consumeResources: true, oneStep: true, ...(action.look === "heal" && { applyEffect: true }) }, actor));
  }

  // A hit the GM has just confirmed still has its damage to roll.
  const armed = attacks.flatMap(({ action }) => action.damage ? targets.flatMap((row) => {
    const ticket = row.token.actorId ? actionPreviewContinuationTickets(actor.data, actor.id, combat, action.damage!.rollId, [row.token.actorId])[0] : undefined;
    return ticket ? [{ action, row, ticket }] : [];
  }) : [])[0];
  const blocked = busy || waiting || !sheet;
  const named = (step: ApproachStep | undefined) => step?.reactions.map((row) => row.name).join(", ") ?? "";

  return <>
    <div className="combat-dock-who">
      <ActorVitals actor={actor} token={token} items={own} assets={assets} onOpen={() => props.onOpenActor(actor.id)} />
      {!gridless && <button type="button" className="combat-dock-walk" aria-pressed={dash} disabled={busy || !canDash} onClick={() => setDash(!dash)}
        title={!canDash ? t("Your action is used, so you can’t Dash") : dash ? t("Dash uses your action. Press to walk at your normal speed.") : t("Press to Dash: twice the distance for your action")}
        aria-label={dash ? t("Dashing, {0} feet left", String(Math.round(left))) : canDash ? t("{0} feet of movement left. Press to Dash.", String(Math.round(left))) : t("{0} feet of movement left", String(Math.round(left)))}>
        <Footprints size={16} aria-hidden="true" />
        <span><strong>{t("{0} ft", String(Math.round(left)))}</strong><small>{dash ? t("Dashing") : t("of {0}", String(speed))}</small></span>
      </button>}
      <div className="combat-dock-targets" role="group" aria-label={t("Target")}>
        {targets.map((row) => {
          const foe = actors.find((entry) => entry.id === row.token.actorId);
          return <button type="button" key={row.token.id} aria-pressed={row.token.id === target?.token.id} data-disposition={row.token.disposition}
            onClick={() => { setPicked(row.token.id); setRisk(undefined); }} title={row.token.name}
            aria-label={gridless ? row.token.name : t("{0}, {1} feet away", row.token.name, String(row.feet))}>
            <Portrait compact name={row.token.name} src={actorPortraitImage(foe, row.token, assets)?.src} adversary={row.token.disposition === "hostile"} />
            <span>{row.token.id === target?.token.id ? row.token.name : gridless ? row.token.name : t("{0} ft", String(row.feet))}</span>
          </button>;
        })}
        {!targets.some((row) => row.foe) && <p>{t("Nobody to fight in sight")}</p>}
      </div>
      <button type="button" className="combat-dock-end" data-ready={actionGone || undefined} disabled={busy || waiting} onClick={() => run(() => props.onEndTurn(combat))}>
        {t("End turn")}<ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
    <div className="combat-dock-acts" aria-busy={!sheet || undefined}>
      {armed && <button type="button" className="combat-dock-act" data-look="melee" data-main disabled={blocked}
        onClick={() => run(() => followUp(armed.action.damage!.rollId, armed.row.token.actorId!, armed.ticket.continuationId))}>
        <Swords size={18} aria-hidden="true" /><strong>{t("Roll damage")}</strong><small>{armed.row.token.name}, {armed.action.damage!.formula}</small>
      </button>}
      {closer && <button type="button" className="combat-dock-act" data-look="walk" data-main disabled={blocked} data-risk={risk === "closer" || undefined}
        onClick={() => careful("closer", closer, () => walk(closer))}>
        <Footprints size={18} aria-hidden="true" /><strong>{t("Move closer")}</strong>
        <small>{risk === "closer" ? t("{0} may strike. Go anyway?", named(closer)) : t("{0} ft toward {1}", String(Math.round(closer.plan.cost)), target!.token.name)}</small>
      </button>}
      {attacks.map((row) => {
        const { action, approach, ranges } = row;
        const Icon = lookIcons[action.look];
        // Nothing can be measured without a grid, so the table judges the distance.
        const far = !gridless && Boolean(target?.foe) && ranges.length > 0 && !approach;
        const asking = risk === action.rollId, used = action.bonus ? spent.bonus : actionGone;
        return <button type="button" className="combat-dock-act" key={action.rollId} data-look={action.look} data-far={far || undefined} data-risk={asking || undefined}
          data-spent={used || undefined} disabled={blocked || used || far || !target?.foe}
          onClick={() => careful(action.rollId, approach?.move, () => attack(row, target!.token))}>
          <Icon size={18} aria-hidden="true" />
          <strong>{action.label} <span>{action.roll}</span></strong>
          <small>{used ? action.bonus ? t("Bonus action used") : ranInstead ? t("Dashing took your action") : t("Action used") : asking ? t("{0} may strike. Go anyway?", named(approach?.move)) : reachText(row, target?.foe && !gridless ? target : undefined) ?? action.damage?.formula ?? t("Attack")}</small>
        </button>;
      })}
      {!linked && attacks.map(({ action: { rollId, label, damage } }) => damage && <button type="button" className="combat-dock-act" key={rollId + "-damage"} data-look="melee"
        disabled={blocked || !target?.foe} onClick={() => run(() => damageOnly(damage.rollId, target!.token.actorId!))}>
        <Dices size={18} aria-hidden="true" /><strong>{t("Roll damage")}</strong><small>{label}, {damage.formula}</small>
      </button>)}
      {sheet ? <ReadyActions actions={others} disabled={blocked} actionGone={ranInstead} onRun={other} onMore={() => props.onOpenActor(actor.id)} />
        : <p role="status">{loaded?.error ? <button type="button" className="ghost-button" onClick={sheets.retry}>{t("Try again")}</button> : t("Loading actions…")}</p>}
    </div>
  </>;
}
