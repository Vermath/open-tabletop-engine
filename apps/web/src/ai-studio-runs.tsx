import { aiMemoryFactStatus, type AiMemoryFact, type AudioTrack, type MapAsset, type Proposal } from "@open-tabletop/core";
import { Check, Circle, CircleAlert, CircleStop, LoaderCircle, Map as MapIcon, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isLibrarySound, libraryTrack } from "./audio-library.js";
import type { useSoundboard } from "./use-soundboard.js";
import { formatNumber } from "./sheet-format.js";
import { ProposalAssetPreview, proposalAssetPreviews, type PreviewPlayback } from "./proposal-asset-preview.js";
import { t } from "./i18n.js";
import type { AiStudio, AiStudioRun, AiStudioStepState, EncounterTrial } from "./use-ai-studio.js";

export interface AiStudioRunActions {
  playback: PreviewPlayback;
  audioLibrary?: {
    assets: MapAsset[];
    tracks: AudioTrack[];
    add: ReturnType<typeof useSoundboard>["controls"]["onCreateTrack"];
  };
  proposals: Proposal[];
  memory: AiMemoryFact[];
  canApply: boolean;
  canRevert: boolean;
  approveAndApply(proposal: Proposal): Promise<unknown> | void;
  rejectProposal(proposal: Proposal): Promise<unknown> | void;
  revertProposal(proposal: Proposal): Promise<void>;
  approveMemory(fact: AiMemoryFact): Promise<unknown> | void;
  openScene(sceneId: string): void;
}

interface RunProps extends AiStudioRunActions {
  studio: AiStudio;
  soundUnavailable(renderer: AiStudioRun["soundRenderer"]): boolean;
}

const difficultyNames = () => ({ trivial: t("Trivial"), easy: t("Easy"), standard: t("Standard"), hard: t("Hard"), deadly: t("Deadly") }) as Record<string, string>;

function Trial({ trial, adjusted }: { trial: EncounterTrial; adjusted?: boolean }) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return <>
    <b>{t("Your party won {0} of {1} fights", percent(trial.winRate), trial.fights)}</b>
    <span>{t("Someone went down in {0}. A fight took about {1} rounds.", percent(trial.someoneFellRate), Math.max(1, Math.round(trial.averageRounds)))}</span>
    {adjusted && <span>{t("The number of enemies was changed to suit your party.")}</span>}
    {trial.withoutAttacks > 0 && <span>{t("Characters without an attack on their sheet fought with a typical weapon.")}</span>}
  </>;
}

function StepIcon({ state }: { state: AiStudioStepState }) {
  if (state === "active") return <LoaderCircle className="ai-run-spinner" size={16} aria-hidden="true" />;
  if (state === "done") return <Check size={16} aria-hidden="true" />;
  if (state === "failed") return <CircleAlert size={16} aria-hidden="true" />;
  if (state === "stopped") return <CircleStop size={16} aria-hidden="true" />;
  return <Circle size={16} aria-hidden="true" />;
}

function Elapsed({ run }: { run: AiStudioRun }) {
  const [now, setNow] = useState(Date.now());
  const running = run.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [running]);
  const seconds = Math.max(0, Math.round(((run.finishedAt ?? now) - run.startedAt) / 1_000));
  return <span className="ai-run-time">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
}

/** What AI Studio is working on now, and what came out of it, with the decision right beside the result. */
export function AiStudioRuns(props: RunProps) {
  const list = useRef<HTMLElement>(null);
  const newest = props.studio.runs[0];
  const started = newest?.status === "running" ? newest.startedAt : undefined;
  // The form can fill the screen, so bring the progress to whoever just pressed the button.
  useEffect(() => {
    if (started && Date.now() - started < 1_000) list.current?.querySelector(".ai-run")?.scrollIntoView({ block: "start" });
  }, [started]);
  if (!newest) return null;
  return (
    <section ref={list} className="ai-runs" aria-label={t("AI results")}>
      {props.studio.runs.map((run) => <RunCard key={run.id} {...props} run={run} />)}
    </section>
  );
}

/** Connection trouble reads the same whatever caused it, so it gets plain words and keeps the details for whoever runs the server. */
function RunError({ message }: { message: string }) {
  if (message.includes("Codex Sound")) {
    return <p className="ai-run-error" role="alert">{t("The Sound tool couldn’t return a WAV. Choose AI design · local WAV or ask the host to check the tool.")}</p>;
  }
  if (!/codex|websocket|ws:\/\//i.test(message)) return <p className="ai-run-error" role="alert">{message}</p>;
  return (
    <div className="ai-run-error" role="alert">
      <p>{/time/i.test(message) ? t("OpenAI took too long to answer. Try again.") : t("The server couldn't get an answer from OpenAI. Try again in a moment.")}</p>
      <details><summary>{t("Technical details")}</summary><code>{message}</code></details>
    </div>
  );
}

function RunCard(props: RunProps & { run: AiStudioRun }) {
  const { run, studio } = props;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [duration, setDuration] = useState<number>();
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const drafts = run.proposalIds.map((id) => props.proposals.find((proposal) => proposal.id === id)).filter((proposal): proposal is Proposal => Boolean(proposal));
  const waiting = drafts.filter((proposal) => proposal.status === "pending" || proposal.status === "approved");
  const applied = drafts.filter((proposal) => proposal.status === "applied");
  const undoable = applied.length > 0 && !waiting.length && applied.every((proposal) => proposal.inverseChangesJson?.length && proposal.revertGuardsJson?.length);
  const facts = props.memory.filter((fact) => run.memoryIds.includes(fact.id));
  const previews = drafts.filter((proposal) => proposal.status !== "rejected" && proposal.status !== "reverted").flatMap(proposalAssetPreviews);
  const running = run.status === "running";
  const finishedSound = run.task === "sound" && run.status === "done";
  const savedSound = finishedSound && !waiting.length && applied.length && previews.length === 1 && previews[0]?.mimeType === "audio/wav"
    ? previews[0] : undefined;
  const sound = savedSound && props.audioLibrary?.assets.find(asset =>
    asset.id === savedSound.id && asset.campaignId === savedSound.campaignId && asset.url === savedSound.url && isLibrarySound(asset));
  const inTracks = sound && props.audioLibrary?.tracks.some(track => track.url === sound.url);
  const mapMissing = run.task === "encounter" && Boolean(run.encounter) && run.steps.some((step) => step.id === "map" && step.state !== "done");
  const outcome = running ? (run.unconfirmed ? t("Checking status") : t("Working"))
    : run.unconfirmed ? t("Completion uncertain")
    : run.status === "waiting" ? t("Waiting for sign-in")
    : waiting.length ? t("Ready to review")
    : applied.length ? run.task === "sound" ? t("Saved to your library") : t("On your table")
    : drafts.some((proposal) => proposal.status === "reverted") ? t("Undone")
    : drafts.some((proposal) => proposal.status === "rejected") ? t("Discarded")
    : run.status === "stopped" ? t("Stopped") : run.status === "failed" ? t("Didn't finish") : t("Done");

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailure(undefined);
    try { await action(); } catch (error) { setFailure(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); }
  };
  const applyAll = () => act(async () => {
    for (const proposal of waiting) await props.approveAndApply(proposal);
    if (run.encounter) props.openScene(run.encounter.sceneId);
  });
  const discardAll = () => act(async () => { for (const proposal of waiting) await props.rejectProposal(proposal); });
  const undoAll = () => act(async () => { for (const proposal of [...applied].reverse()) await props.revertProposal(proposal); });
  const addTrack = () => act(async () => {
    if (!sound || !props.audioLibrary || inTracks || refreshNeeded || busy) return;
    if (!isLibrarySound(sound)) throw new Error(t("This sound is no longer available."));
    const result = await props.audioLibrary.add(libraryTrack(sound, "sfx"));
    setRefreshNeeded(result === "refresh-needed");
  });
  const encounter = run.encounter;
  const steps = (
    <ol className="ai-run-steps" role="status" aria-live="polite">
      {run.steps.map((step) => (
        <li key={step.id} data-state={step.state}>
          <StepIcon state={step.state} />
          <span>{finishedSound && step.state === "done" ? t("Sound created") : step.label}{step.detail && <small>{step.detail}</small>}</span>
        </li>
      ))}
    </ol>
  );

  return (
    <article className="ai-run" data-status={run.status} aria-label={run.title} aria-busy={running}>
      <header>
        <div>
          <h3>{run.title}</h3>
          <span className="ai-run-outcome" role="status" ref={running && run.task === "sound" ? studio.soundProgress : undefined}
            data-tone={running || run.status === "waiting" ? "busy" : waiting.length ? "review" : applied.length ? "applied" : run.status === "failed" ? "failed" : undefined}>
            {outcome}{savedSound && duration !== undefined && <span className="ai-sound-duration">
              {duration === 1 ? t(" · 1 second") : t(" · {0} seconds", formatNumber(duration))}
            </span>}
          </span>
        </div>
        {!finishedSound && <Elapsed run={run} />}
        {running ? <button className="ghost-button" type="button" onClick={() => studio.stop(run.id)}><CircleStop size={15} /> {t("Stop##ai")}</button>
          : <button className="icon-button" type="button" aria-label={t("Hide this result")} title={t("Hide this result")} onClick={() => studio.dismiss(run.id)}><X size={15} /></button>}
      </header>
      {!finishedSound && steps}
      {running && <p className="ai-run-hint">{t("This can take a few minutes. You can keep using the table meanwhile.")}</p>}
      {run.error && <RunError message={run.error} />}
      {encounter && (
        <div className="ai-run-encounter">
          <p>{encounter.summary}</p>
          <dl>
            {encounter.monsters.length > 0 && <div><dt>{t("Enemies")}</dt><dd><ul className="ai-run-enemies">{encounter.monsters.map((monster) => <li key={monster.name}><b>{monster.count}×</b> {monster.name}</li>)}</ul></dd></div>}
            {encounter.difficulty && <div><dt>{t("Difficulty for this party")}</dt><dd>{difficultyNames()[encounter.difficulty] ?? encounter.difficulty}</dd></div>}
            {encounter.trial && <div><dt>{t("Test fights")}</dt><dd className="ai-run-trial"><Trial trial={encounter.trial} adjusted={encounter.adjusted} /></dd></div>}
            <div><dt>{t("Scene")}</dt><dd>{encounter.sceneName}</dd></div>
            {encounter.objectives.length > 0 && <div><dt>{t("Objectives")}</dt><dd>{encounter.objectives.join(" · ")}</dd></div>}
          </dl>
        </div>
      )}
      {previews.length > 0 && <div className="ai-run-images" data-single={previews.length === 1 || undefined}>{previews.map((asset) =>
        <ProposalAssetPreview key={asset.id} asset={asset} playback={props.playback} deferSound={run !== studio.runs[0]} onDuration={setDuration}
          caption={asset.mimeType === "audio/wav" ? (asset.name === run.title ? t("Private preview") : t("Private preview · {0}", asset.name)) : undefined} />)}</div>}
      {run.task !== "encounter" && drafts.filter((proposal) => !proposalAssetPreviews(proposal).length).map((proposal) => <p key={proposal.id} className="ai-run-text">{recapText(proposal)}</p>)}
      {run.task === "memory" && facts.map((fact) => (
        <div className="ai-run-memory" key={fact.id}>
          <p>{fact.text}</p>
          {aiMemoryFactStatus(fact) === "approved" ? <span><Check size={14} aria-hidden="true" /> {t("Saved to campaign memory")}</span>
            : aiMemoryFactStatus(fact) === "candidate" ? <button className="primary-button" type="button" disabled={busy || !props.canApply} onClick={() => void act(async () => { await props.approveMemory(fact); })}><Check size={15} /> {t("Remember this")}</button>
            : <span>{t("No longer in use")}</span>}
        </div>
      ))}
      {failure && <p className="ai-run-error" role="alert">{failure}</p>}
      {!running && (
        <div className="ai-run-actions">
          {sound && (inTracks ? <span role="status"><Check size={15} aria-hidden="true" /> {t("Added to Tracks")}</span>
            : refreshNeeded ? <small role="alert">{t("Track added. Reload the table to refresh the list before adding another.")}</small>
            : <button className="primary-button" type="button" disabled={busy} onClick={() => void addTrack()}><Plus size={16} /> {t("Add to Tracks")}</button>)}
          {waiting.length > 0 && <>
            <button className="primary-button" type="button" disabled={busy || !props.canApply} onClick={() => void applyAll()}><Check size={16} /> {run.task === "sound" ? t("Save to library") : encounter ? t("Add to table and open") : waiting.length > 1 ? t("Use all {0}", waiting.length) : t("Use this")}</button>
            <button className="ghost-button" type="button" disabled={busy || !props.canApply} onClick={() => void discardAll()}><X size={15} /> {t("Discard")}</button>
          </>}
          {encounter && applied.length > 0 && !waiting.length && <button className="primary-button" type="button" onClick={() => props.openScene(encounter.sceneId)}><MapIcon size={16} /> {t("Open scene")}</button>}
          {/* Closing the sign-in screen leaves the job waiting, so it needs a way on. */}
          {run.status !== "done" && drafts.every((proposal) => proposal.status !== "rejected" && proposal.status !== "reverted")
            && <button className="ghost-button" type="button" disabled={run.task === "sound" && props.soundUnavailable(run.soundRenderer)}
              onClick={() => studio.retry(run.id)}><RotateCcw size={15} /> {run.status === "waiting" ? t("Continue") : mapMissing && !run.unconfirmed ? t("Paint the map again") : t("Try again")}</button>}
          {undoable && <button className="ghost-button" type="button" disabled={busy || !props.canRevert} onClick={() => void undoAll()}><RotateCcw size={15} /> {t("Undo")}</button>}
        </div>
      )}
      {waiting.length > 0 && !props.canApply && !running && <p className="ai-run-hint">{t("Someone who may apply AI changes has to approve this.")}</p>}
      {finishedSound && <details className="ai-sound-details">
        <summary>{t("Details")}</summary>
        {steps}
        <span>{t("Generation time")} <Elapsed run={run} /></span>
      </details>}
    </article>
  );
}

function recapText(proposal: Proposal): string {
  const journal = proposal.changesJson.find((change) => change.entity === "journal")?.data.body;
  return typeof journal === "string" ? journal : proposal.summary;
}
