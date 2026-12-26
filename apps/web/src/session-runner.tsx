import type { CampaignSession, Combat } from "@open-tabletop/core";
import { BookOpen, Check, ChevronLeft, ChevronRight, Dices, Eye, Film, Lock, MapPin, ScrollText, SkipForward, Sparkles, Swords, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { apiPatch, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { opaqueMutationKey } from "./shared-mutation.js";
import { DeferredPanel, LazyPartyRollPanel, LazySessionReplayEditor } from "./deferred-panels.js";
import { writeDevicePreference } from "./device-preference.js";
import { EncounterRewards } from "./encounter-rewards.js";
import { rewardDraftKey } from "./encounter-split.js";
import { HandoutAssetGallery } from "./handout-asset-gallery.js";
import { handoutPresentationImages, type HandoutLibraryItem } from "./handout-library-state.js";
import { t } from "./i18n.js";
import type { JournalCreateOptions } from "./journal-panel.js";
import { MarkdownDocument } from "./markdown-document.js";
import { partyRollsForSeat } from "./party-roll-access.js";
import { PresentToPlayers } from "./presentation.js";
import { currentStep, notesWithClue, pinStep, plannedRollEditor, playableSteps, stepReceiptId, withSavedReceipts, type RollStep, type RunPosition, type SessionRun, type Step } from "./session-run.js";
import { errorMessage } from "./sheet-format.js";
import "./session-run.css";

export interface RunTools {
  member: CampaignMemberInfo;
  snapshot: Snapshot;
  handouts: HandoutLibraryItem[];
  onHandout(id: string): void;
  run?: SessionRun;
  sceneId?: string;
  scenes: Snapshot["scenes"];
  canRequestRoll: boolean;
  dnd: boolean;
  onRun(run: SessionRun): void;
  onChange(run?: SessionRun): void;
  onScene(id: string): void;
  onActivate?(): Promise<void>;
  onEncounter(id: string): void;
  onCombat(): void;
  onCharacters(): void;
  onShowActor(id: string): void;
  onRefresh(): Promise<void>;
  onCreateRecap?(options: JournalCreateOptions): Promise<void>;
  onStudio?(task: "memory" | "recap"): void;
}

interface RunProps {
  tools: RunTools;
  session: CampaignSession;
  run: SessionRun;
  planWarning?: string;
  onOpen?(): void;
  onComplete(): void;
}

export function SessionRunner({ session, tools, run, planWarning, onOpen, onComplete }: RunProps) {
  const { position } = run;
  const steps = playableSteps(session);
  const index = currentStep(steps, position);
  const step = steps[index];
  const skipped = position.skipped ?? [];
  const firstSkipped = steps.findIndex((row) => skipped.includes(row.id));
  const actionId = step && stepReceiptId(step);
  const label = useRef<HTMLDivElement>(null);
  const { onChange } = tools;
  useEffect(() => {
    // Only deliberate navigation moves focus. Returning from player preview
    // or map focus mode remounts this strip and must preserve the opener.
    if (!run.focusCue || !label.current) return;
    const strip = label.current.parentElement;
    if (strip) strip.scrollTop = 0;
    label.current.focus({ preventScroll: true });
    onChange({ ...run, focusCue: false });
  }, [run, onChange]);
  function checkReceipts() {
    const next = withSavedReceipts(run.key, position, steps);
    if (next !== position) onChange({ ...run, position: next });
    return next.sent.some((row) => row.actionId === actionId);
  }
  const refreshReceipts = useEffectEvent(() => { checkReceipts(); });
  useEffect(() => {
    // Recheck on mount too, for example after leaving a player preview.
    refreshReceipts();
    const focus = () => refreshReceipts();
    const sync = (event: StorageEvent) => {
      if (event.key === run.key) refreshReceipts();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", focus);
    };
  }, [run.key]);
  function save(update: RunPosition, focusCue = false) {
    const next = withSavedReceipts(run.key, update, steps);
    onChange({ key: run.key, position: next, focusCue, unsaved: !writeDevicePreference(run.key, next) });
  }
  function go(to: number, skip = false) {
    const next = pinStep(position, steps, to);
    if (step && to > index) {
      next.skipped = skipped.filter((id) => id !== step.id);
      if (skip) next.skipped.push(step.id);
    }
    save(next, true);
  }
  return <section className="session-runner" aria-label={t("Run session")}>
    <div className="runner-cue" tabIndex={-1} ref={label} aria-live="polite" aria-atomic="true">
      <small><Lock size={12} aria-hidden="true" /> {t("GM only")} · {step ? t("Step {0} of {1}", index + 1, steps.length) : t("Wrap up")} · {session.title}</small>
      {step && skipped.includes(step.id) && <small>{t("Skipped")}</small>}
      <strong>{step?.title ?? (steps.length ? t("End of plan") : t("Add an agenda or steps in the full plan."))}</strong>
      {step?.note && <p>{step.note}</p>}
      {planWarning && <small role="status">{planWarning}</small>}
    </div>
    <div className="runner-options">
      {step && actionId && <StepAction key={actionId} planDirty={!!planWarning}
        session={session} tools={tools} step={step} checkReceipts={checkReceipts} sent={position.sent.find((row) => row.actionId === actionId)}
        onSent={(requestId) => save({ ...position, sent: [...position.sent.filter((row) => row.actionId !== actionId), { actionId, requestId }] })} />}
      {!step && firstSkipped >= 0 && <button type="button" className="ghost-button small" onClick={() => go(firstSkipped)}>{t("Revisit skipped steps ({0})", skipped.length)}</button>}
      {(!step || step.kind === "recap") && <WrapUp session={session} tools={tools} />}
      {!step && <button type="button" className="primary-button small" disabled={!!planWarning} onClick={onComplete}><Check size={14} /> {t("Complete session")}</button>}
    </div>
    <nav aria-label={t("Session steps")}>
      <button type="button" className="ghost-button small" disabled={index < 1} onClick={() => go(index - 1)}><ChevronLeft size={14} /> {t("Back")}</button>
      {step && <>
        <button type="button" className="ghost-button small" onClick={() => go(index + 1, true)}>{t("Skip")} <SkipForward size={13} /></button>
        <button type="button" className="primary-button small" onClick={() => go(index + 1)}>{t("Next")} <ChevronRight size={14} /></button>
      </>}
      {onOpen && <button type="button" className="ghost-button small" onClick={onOpen}><BookOpen size={14} /> {t("Full plan")}</button>}
      <button type="button" className="icon-button" aria-label={t("Hide session steps")} title={t("Hide session steps")} onClick={() => tools.onChange()}><X size={16} /></button>
    </nav>
    {run.unsaved && <small role="status">{t("The current step could not be saved on this device.")}</small>}
  </section>;
}

function StepAction({ step, tools, session, sent, onSent, checkReceipts, planDirty }: {
  planDirty: boolean;
  checkReceipts(): boolean;
  step: Step; tools: RunTools; session: CampaignSession; sent?: RunPosition["sent"][number]; onSent(requestId?: string): void;
}) {
  const { member, snapshot } = tools;
  const { campaignId } = session;
  const [showHandout, setShowHandout] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const read = <T extends { id: string; campaignId: string },>(rows: T[]) =>
    rows.find((row) => "targetId" in step && row.id === step.targetId && row.campaignId === campaignId);
  const scene = step.kind === "scene" && read(tools.scenes);
  const encounter = step.kind === "encounter" && member.permissions.includes("combat.manage") && read(snapshot.encounters);
  const handout = step.kind === "handout" && member.permissions.includes("handout.update") && read(tools.handouts);
  const clue = step.recapNote?.trim();
  const notes = clue && notesWithClue(session.notes, clue);
  async function change(action: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { saving.current = false; setBusy(false); }
  }
  async function addClue() {
    if (planDirty || !notes || notes === session.notes) return;
    await apiPatch(`/api/v1/campaign-sessions/${encodeURIComponent(session.id)}`, { expectedUpdatedAt: session.updatedAt, notes },
      { idempotencyKey: opaqueMutationKey("session-clue", [session.id, session.updatedAt, step.id, clue]) });
    await tools.onRefresh();
  }
  return <>
    {step.kind === "roll" && tools.canRequestRoll &&
      <RunRoll tools={tools} sessionId={session.id} step={step} requestId={sent?.requestId} onSent={onSent} />}
    {scene && (scene.id !== tools.sceneId
      ? <button type="button" className="ghost-button small" onClick={() => tools.onScene(scene.id)}><MapPin size={14} /> {t("Open {0}", scene.name)}</button>
      : scene.active ? <small>{t("{0} is live", scene.name)}</small>
        : tools.onActivate && <button type="button" className="ghost-button small" disabled={busy} onClick={() => void change(tools.onActivate!)}><Eye size={14} /> {t("Show {0} to players", scene.name)}</button>)}
    {encounter && <button type="button" className="ghost-button small" aria-haspopup="dialog" onClick={() => tools.onEncounter(encounter.id)}><Swords size={14} /> {t("Open {0}", encounter.name)}</button>}
    {handout && <>
      {sent && <small>{t("Handout presented")}</small>}
      <button type="button" className="ghost-button small" aria-haspopup={sent ? undefined : "dialog"}
        onClick={() => sent ? tools.onHandout(handout.id) : setShowHandout(true)}>
        <ScrollText size={14} /> {sent ? t("Open in Handouts") : t("Present {0}", handout.title)}
      </button>
      {showHandout && <ShowHandout key={handout.updatedAt} tools={tools} handout={handout} presented={!!sent} checkReceipts={checkReceipts} onClose={() => setShowHandout(false)} onSent={onSent} />}
    </>}
    {step.kind === "rewards" && <Rewards tools={tools} session={session} />}
    {scene && scene.id === tools.sceneId && !scene.active && !tools.onActivate &&
      <small>{t("Check your scene permissions and save or discard any map edits before showing this scene.")}</small>}
    {((step.kind === "scene" && !scene) || (step.kind === "encounter" && !encounter) || (step.kind === "handout" && !handout)
      || (step.kind === "roll" && !tools.canRequestRoll)) && <small>{t("Action unavailable. Check the link and permissions in the full plan.")}</small>}
    {notes && (notes === session.notes ? <small>{t("Added to notes")}</small>
      : <details className="run-clue">
        <summary>{t("Mark for recap")}</summary>
        <p>{clue}</p>
        {notes.length > 20000 ? <small>{t("Make room in session notes first.")}</small>
          : <button type="button" className="ghost-button small" disabled={busy || planDirty} onClick={() => void change(addClue)}>{t("Add to session notes")}</button>}
      </details>)}
    {error && <small role="alert">{error}</small>}
  </>;
}

function RunRoll({ tools, sessionId, step, requestId, onSent }: {
  tools: RunTools; sessionId: string; step: RollStep; requestId?: string; onSent(id: string): void;
}) {
  const { member, snapshot } = tools;
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState<ReturnType<typeof plannedRollEditor>>();
  function openRoll() {
    // Another tab can submit while this step is visible. Read on open,
    // retaining local edits and any submission held only in memory.
    const draft = attempt?.editor.snapshot();
    if (!attempt || !draft?.value.key || (draft.value.key === attempt.key && !attempt.editor.review(draft))) {
      setAttempt(plannedRollEditor(member, sessionId, step));
    }
    setOpen(true);
  }
  return <>
    <button type="button" className="ghost-button small" aria-haspopup="dialog" onClick={openRoll}>
      <Dices size={15} /> {requestId ? t("Roll results") : t("Prepare party roll")}
    </button>
    {open && attempt && <DeferredPanel label={t("Party rolls")}>
      <LazyPartyRollPanel campaignId={member.campaignId} canManage planned={{ ...attempt, requestId, onSent, onClose: () => setOpen(false) }}
        requests={partyRollsForSeat(snapshot, member, true, true)} truncated={snapshot.history?.collections.partyRollRequests?.truncated}
        onRefresh={tools.onRefresh} />
    </DeferredPanel>}
  </>;
}

function ShowHandout({ tools, handout, onClose, onSent, presented, checkReceipts }: {
  presented: boolean; checkReceipts(): boolean;
  tools: RunTools; handout: HandoutLibraryItem; onClose(): void; onSent(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [receipt, setReceipt] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  function dismiss() {
    if (pending) return;
    dialog.current?.close();
    onClose();
  }
  return <dialog ref={dialog} className="run-handout" aria-label={handout.title} onCancel={(event) => { event.preventDefault(); dismiss(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header><h2>{handout.title}</h2>
      <button type="button" className="icon-button" aria-label={t("Close handout")} disabled={pending} onClick={dismiss}><X size={16} /></button>
    </header>
    {receipt || (presented && !pending) ? <p role="status">{receipt || t("Handout presented")}</p> :
      <PresentToPlayers initiallyOpen alreadyPresented={checkReceipts} onPending={setPending} campaignId={handout.campaignId} members={tools.snapshot.members}
        target={{ targetType: "handout", targetId: handout.id, expectedUpdatedAt: handout.updatedAt }}
        onDelivery={(delivered, total) => {
          if (!delivered) return;
          setReceipt(t("Reached {0} of {1} selected players.", delivered, total));
          onSent();
        }}
        savedPreview={<div className="handout-preview">
          <MarkdownDocument source={handout.body} label={t("Saved handout for presentation")} />
          <HandoutAssetGallery assets={handoutPresentationImages(handout, tools.snapshot.assets)} />
        </div>} />}
    <button type="button" className="ghost-button small" disabled={pending} onClick={() => { dismiss(); tools.onHandout(handout.id); }}>
      {t("Manage saved audience")}
    </button>
  </dialog>;
}

function Rewards({ tools, session }: { tools: RunTools; session: CampaignSession }) {
  const { member, snapshot } = tools;
  const [choice, setChoice] = useState("");
  const battles = snapshot.combats.filter((battle) => battle.campaignId === session.campaignId && !!session.startedAt
    && (battle.createdAt >= session.startedAt || ((battle.active || battle.updatedAt >= session.startedAt)
      && !!battle.encounterId && session.encounterIds.includes(battle.encounterId))))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const title = (battle: Combat) => snapshot.encounters.find((row) => row.id === battle.encounterId)?.name ?? t("Combat");
  const selected = battles.find((row) => row.id === choice) ?? battles[0];
  return <>
    {selected && tools.dnd && rewardDraftKey(member, selected.id) && <>
      <select aria-label={t("Reward encounter")} value={selected.id} onChange={(event) => setChoice(event.target.value)}>
        {battles.map((battle, i) => <option key={battle.id} value={battle.id}>{battles.length - i}. {title(battle)}</option>)}
      </select>
      <EncounterRewards key={selected.id} combat={selected} controls={{ dndSeat: member, onRefresh: tools.onRefresh, onShowRewardActor: tools.onShowActor }} />
    </>}
    {member.permissions.includes("combat.manage") && !!battles.length &&
      <button type="button" className="ghost-button small" onClick={tools.onCombat}>{t("Combat & loot")}</button>}
    {member.permissions.includes("actor.read") && <button type="button" className="ghost-button small" onClick={tools.onCharacters}>{t("Open character sheets")}</button>}
  </>;
}

function WrapUp({ tools, session }: { tools: RunTools; session: CampaignSession }) {
  const [highlights, setHighlights] = useState(false);
  return <>
    {tools.onCreateRecap && <>
      <button type="button" className="ghost-button small" aria-haspopup="dialog" onClick={() => setHighlights(true)}>
        <Film size={14} /> {t("Session highlights")}
      </button>
      {highlights && <DeferredPanel label={t("Session highlights")}>
        <LazySessionReplayEditor campaignId={session.campaignId} seat={tools.member} source={tools.snapshot} sessionId={session.id}
          canReadPrivate onCreate={tools.onCreateRecap} onClose={() => setHighlights(false)} />
      </DeferredPanel>}
    </>}
    {tools.onStudio && <>
      {tools.member.permissions.includes("journal.create") && <button type="button" className="ghost-button small" onClick={() => tools.onStudio?.("recap")}>
        <Sparkles size={14} /> {t("AI recap")}
      </button>}
      <button type="button" className="ghost-button small" onClick={() => tools.onStudio?.("memory")}>{t("Campaign memory")}</button>
    </>}
  </>;
}
