import type { MapAsset, Scene } from "@open-tabletop/core";
import { ArrowUpRight, Check, CircleAlert, ClipboardCheck, Eye, FileImage, Map, RefreshCw, UserRound, Users, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiCheckMapAsset, type CampaignSessionInfo } from "./api.js";
import { t } from "./i18n.js";
import { SessionCheckBoard } from "./session-check-board.js";
import { checkResources, checkScenes, checkSeats, checkSessionLinks, planLinks, type CheckFinding, type CheckSeat } from "./session-check.js";
import { checkRevision, useSessionChecks } from "./session-check-previews.js";
import type { CheckTarget, SessionCheckContext } from "./session-check-navigation.js";
import { serverTime } from "./table-tools-state.js";
import "./session-check.css";

interface PanelProps {
  campaignId: string;
  context: SessionCheckContext;
  session?: CampaignSessionInfo;
  preferredSceneId?: string;
  unsaved: boolean;
  onClose(): void;
}

type Actions = { open(target?: CheckTarget): void; unsaved: boolean };

function linkCounts(links: ReturnType<typeof planLinks>) {
  const { scene, encounter, handout } = links;
  const counts = [
    scene.size === 1 ? t("1 linked map") : t("{0} linked maps", scene.size),
    encounter.size === 1 ? t("1 linked encounter") : t("{0} linked encounters", encounter.size),
  ];
  if (handout.size) counts.push(handout.size === 1 ? t("1 linked handout") : t("{0} linked handouts", handout.size));
  return counts.join(" · ");
}

function ReviewStatus({ total, pending }: { total: number; pending?: boolean }) {
  return <strong data-review={!!total || undefined}>
    {total ? <><CircleAlert size={15} aria-hidden="true" />{t("{0} to review", total)}</> :
      pending ? "Checking seats…" : <><Check size={15} aria-hidden="true" />{t("No issues found")}</>}
  </strong>;
}

function Findings({ rows, open, unsaved }: Actions & { rows: CheckFinding[] }) {
  if (!rows.length) return null;
  return <ul className="session-check-findings">
    {rows.map(({ title, detail, action, target }, index) => <li key={index}>
      <CircleAlert size={16} aria-hidden="true" />
      <div><strong>{title}</strong><p>{detail}</p></div>
      <button type="button" className="ghost-button" disabled={!!target && unsaved} onClick={() => open(target)}>
        {action}<ArrowUpRight size={14} aria-hidden="true" />
      </button>
    </li>)}
  </ul>;
}

function useFileChecks(files: MapAsset[]) {
  const [checked, setChecked] = useState(0);
  const [issues, setIssues] = useState<CheckFinding[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function verify() {
    if (busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setBusy(true);
    try {
      for (let index = checked; index < Math.min(files.length, checked + 25); index++) {
        const asset = files[index]!;
        const ok = await apiCheckMapAsset(asset, controller.signal);
        if (controller.signal.aborted) return;
        if (!ok) setIssues((before) => [...before, {
          title: asset.name, detail: "The server couldn’t deliver the expected file. Check the original or replace the artwork.",
          action: "Find file", target: { kind: "assets", search: asset.name },
        }]);
        setChecked(index + 1);
      }
    } catch {
      if (!controller.signal.aborted) setError("File checks stopped. Check your connection and permissions, then try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return { checked, issues, busy, error, verify };
}

function SceneReview({ scene, seats, context, plan, preferredUserId, onSelect, ...actions }: Actions & {
  scene: Scene;
  seats: CheckSeat[];
  context: SessionCheckContext;
  plan?: { counts: string; findings: CheckFinding[] };
  preferredUserId: string;
  onSelect(userId: string): void;
}) {
  const { source } = context;
  const { select, userId, reports, report, board } = useSessionChecks(scene, seats, context.viewerId, preferredUserId);
  const current = seats.find((row) => row.member.userId === userId);
  const detail = useRef<HTMLElement>(null);
  const media = checkResources(source, scene, source.tableTools ? serverTime(source.tableTools) : Date.now());
  const files = useFileChecks(media.managed);
  const issues = [...media.findings, ...(plan?.findings ?? []), ...files.issues];
  const total = [...reports.values()].reduce((sum, item) => sum + (item.result?.findings.length ?? 1), issues.length);
  const result = report?.result;
  const auth = current?.member;
  const online = seats.filter((item) => item.online).length;

  return <>
    <div className="session-check-summary" role="status">
      <span><Users size={15} aria-hidden="true" />{online} of {seats.length} online</span>
      {reports.size < seats.length && <span>Checked {reports.size} of {seats.length}</span>}
      <ReviewStatus total={total} pending={reports.size < seats.length} />
    </div>
    {current && auth ? <div className="session-check-layout">
      <section aria-label="Players and observers" className="session-check-seats">
        <h3>Players and observers</h3>
        <div className="session-check-list">
          {seats.map((seat) => {
            const id = seat.member.userId;
            const row = reports.get(id);
            const count = row?.result?.findings.length ?? 0;
            const message = !row ? "Checking…" : row.error ? "Unavailable" : count ? count + " to review" : "Checked";
            return <button key={id} type="button" aria-pressed={id === userId} data-review={!!count || !!row?.error || undefined}
              onClick={() => {
                select(id);
                onSelect(id);
                detail.current?.scrollIntoView({ block: "nearest" });
              }}>
              <strong>{seat.member.user.displayName}</strong>
              <small><span data-online={seat.online || undefined} />{seat.atScene ? "On map" : seat.online ? "Online" : "Offline"}
                {seat.member.role === "observer" && " · Observer"}</small>
              <small>{message}</small>
            </button>;
          })}
        </div>
        <p>Online counts reflect current connections. Offline players can still join.</p>
      </section>
      <section ref={detail} className="session-check-seat" aria-label={"Board for " + auth.user.displayName}>
        <div className="session-check-row">
          <h3><Eye size={16} aria-hidden="true" /> {auth.user.displayName}</h3>
          <small>{auth.role === "observer" ? "Observer" : "Player"} · Read-only preview</small>
        </div>
        {board ? <SessionCheckBoard key={board.playerId} board={board} /> : report?.error ?
          <div className="session-check-placeholder"><CircleAlert size={22} aria-hidden="true" /><p role="alert">{report.error}</p></div> :
          <div className="session-check-placeholder"><Eye size={22} aria-hidden="true" /><p>Loading this seat’s map…</p></div>}
        {result && <dl className="session-check-counts">
          <div><dt>Visible tokens</dt><dd>{result.visible}</dd></div>
          {auth.role === "player" && <>
            <div><dt>Controlled</dt><dd>{result.owned}</dd></div>
            <div><dt>Movable</dt><dd>{result.movable}</dd></div>
            <div><dt>Sight sources</dt><dd>{result.sight}</dd></div>
          </>}
        </dl>}
        {auth.role === "player" && <div className="session-check-sheets">
          {current.sheets.length ? current.sheets.map((actor) => <button key={actor.id} type="button"
            className="ghost-button" disabled={actions.unsaved} aria-label={"Open sheet for " + actor.name}
            onClick={() => actions.open({ kind: "actor", actorId: actor.id })}>
            <UserRound size={14} aria-hidden="true" /> {actor.name} <ArrowUpRight size={13} aria-hidden="true" />
          </button>) : <small>No assigned sheet</small>}
        </div>}
        {result && <Findings rows={result.findings} {...actions} />}
      </section>
    </div> : <p>No players or observers have joined this campaign yet. You can still check its maps and links.</p>}
    <section className="session-check-resources" aria-label="Map files and links">
      <div className="session-check-row">
        <div>
          <h3><FileImage size={16} aria-hidden="true" /> Map files and links</h3>
          <p>{media.references} media {media.references === 1 ? "reference" : "references"}
            {plan && " · " + plan.counts}</p>
          {!!media.managed.length && <small role="status">Tested {files.checked} of {media.managed.length} managed files</small>}
        </div>
        {files.checked < media.managed.length && <button type="button" className="ghost-button" disabled={files.busy} onClick={() => void files.verify()}>
          {files.busy ? "Testing…" : media.managed.length - files.checked > 25 ? "Test next 25 files" : "Test files"}
        </button>}
      </div>
      {files.error && <p role="alert">{files.error}</p>}
      <Findings rows={issues} {...actions} />
    </section>
  </>;
}

export function SessionCheckPanel({ campaignId, context, session: selected, preferredSceneId, unsaved, onClose }: PanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState("");
  const [userId, setUserId] = useState("");
  const [run, setRun] = useState(0);
  const [error, setError] = useState("");
  const session = selected?.campaignId === campaignId ? selected : undefined;
  const scenes = checkScenes(context.source, campaignId, preferredSceneId, session);
  const scene = scenes.find((scene) => scene.id === selection) ?? scenes[0];
  const seats = scene ? checkSeats(context.source, scene) : [];
  const links = session && planLinks(session);
  const plan = links && { counts: linkCounts(links), findings: checkSessionLinks(context.source, campaignId, session) };
  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  function open(target?: CheckTarget) {
    if (target && (unsaved || !context.open(target))) {
      setError("Couldn’t open that item. Return to the desk and check that it’s still available.");
      return;
    }
    onClose();
  }

  return createPortal(<dialog ref={dialog} className="session-check" aria-label="Table check" aria-modal="true"
    onCancel={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <ClipboardCheck size={21} aria-hidden="true" /><h2>Table check</h2>
      <button type="button" className="icon-button" aria-label="Close table check" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="session-check-scroll">
      {scene ? <>
        <div className="session-check-picker">
          <label><span>{session ? "Session " + session.number + " · Map to check" : "Map to check"}</span>
            <select aria-label="Map to check" value={scene.id} onChange={(event) => { setSelection(event.target.value); setError(""); }}>
              {scenes.map((row) => <option key={row.id} value={row.id}>
                {row.name}{row.active ? " · Live" : ""}{links?.scene.has(row.id) ? " · Linked" : ""}
              </option>)}
            </select>
          </label>
          <button type="button" className="ghost-button" onClick={() => { setRun((value) => value + 1); setError(""); }}>
            <RefreshCw size={14} aria-hidden="true" /> Run again
          </button>
        </div>
        <p>{scene.active ? "Live map. Previewing a seat leaves the table unchanged."
          : "Previewing this map as active. Players stay on the live map."}</p>
        {unsaved && <p>Checking the saved plan. Save your draft before opening other tools.</p>}
        <SceneReview key={checkRevision(context, scene, seats) + ":" + run} scene={scene} context={context} seats={seats}
          preferredUserId={userId} onSelect={setUserId} plan={plan} open={open} unsaved={unsaved} />
      </> : <>
        <p>Choose a scene in Manage to preview player seats.</p>
        {plan && <section className="session-check-resources" aria-label={t("Check links")}>
          <h3>{t("Check links")}</h3>
          {unsaved && <p>Checking the saved plan. Save your draft before opening other tools.</p>}
          <div className="session-check-summary" role="status">
            <span>{plan.counts}</span>
            <ReviewStatus total={plan.findings.length} />
          </div>
          <Findings rows={plan.findings} open={open} unsaved={unsaved} />
        </section>}
      </>}
    </div>
    {error && <p className="session-check-error" role="alert">{error}</p>}
    <footer>
      <button type="button" className="ghost-button" disabled={unsaved} onClick={() => open({ kind: "people" })}>
        <Users size={15} aria-hidden="true" /> Manage people
      </button>
      {scene && <button type="button" className="ghost-button" disabled={unsaved} onClick={() => open({ kind: "scene", sceneId: scene.id })}>
        <Map size={15} aria-hidden="true" /> Open map
      </button>}
      <button type="button" className="primary-button" onClick={onClose}>Done</button>
    </footer>
  </dialog>, document.body);
}
