import { tokenCenter, type DoorOffer, type DoorPrompt, type Scene, type Token, type VisionSnapshot } from "@open-tabletop/core";
import { Bell, DoorOpen, LockKeyhole, PanelsTopLeft, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { DoorCommand, DoorProps } from "./door-client.js";
import { errorMessage } from "./sheet-format.js";
import { compassBearing, compassLabel } from "./token-lamp-presets.js";
import "./door-tools.css";
import { t } from "./i18n.js";

type Submit = NonNullable<DoorProps["onDoorInteraction"]>;
type Choice = { key: string; offer: DoorOffer; label: string };

function verb(open: boolean, kind: DoorOffer["kind"]) {
  return (open ? "Open " : "Close ") + kind;
}

export function doorChoice(offer: DoorOffer, now: number) {
  const { tokenId, tokenUpdatedAt: expectedTokenUpdatedAt, locked, access, kind, request } = offer;
  const current = request && Date.parse(request.expiresAt) > now ? request : undefined;
  if (current && !current.declined) return {
    label: "Withdraw request", status: "Waiting for GM", interaction: { action: "withdraw", requestId: current.id } as const,
  };
  if (locked && access === "operate") return { label: "Door locked", status: "Only a GM can unlock it" };
  const open = !offer.open;
  const action = access === "ask" ? "ask" : "use";
  const operation = verb(open, kind);
  return {
    label: action === "use" ? operation : locked ? "Ask to unlock door" : "Ask to " + operation.toLowerCase(),
    status: current?.declined ? "GM declined" : undefined,
    interaction: { action, tokenId, expectedTokenUpdatedAt, open } as const,
  };
}

function DoorIcon({ locked, kind }: Pick<DoorOffer, "kind" | "locked">) {
  const Icon = locked ? LockKeyhole : kind === "window" ? PanelsTopLeft : DoorOpen;
  return <Icon size={16} aria-hidden="true" />;
}

function marker(scene: Scene, door: DoorOffer | DoorPrompt) {
  return <span className="door-marker" key={door.wallId} aria-hidden="true" data-locked={door.locked}
    style={{ left: (door.x / scene.width * 100) + "%", top: (door.y / scene.height * 100) + "%" }}>
    <DoorIcon {...door} />
  </span>;
}

function useInteraction(submit: Submit) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (command: DoorCommand) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await submit(command); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  };
  return { run, busy, error, setError };
}

function NearbyDoor({ scene, choices, selected, select, now, submit }: {
  scene: Scene; choices: Choice[]; selected: Choice; select(key: string): void; now: number; submit: Submit;
}) {
  const { run, busy, error, setError } = useInteraction(submit);
  const hint = useId();
  const { offer } = selected;
  const { label, status, interaction } = doorChoice(offer, now);
  return <div className="nearby-door" aria-live="polite" onKeyDown={(event) => event.stopPropagation()}>
    {error && <p role="alert">{error}</p>}
    {choices.length > 1 && <select aria-label={t("Token and opening")} value={selected.key} disabled={busy}
      onChange={(event) => { select(event.currentTarget.value); setError(""); }}>
      {choices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
    </select>}
    <button type="button" className={interaction ? "primary-button" : "ghost-button"} disabled={busy || !interaction}
      aria-describedby={hint} onClick={() => interaction && void run({
        sceneId: scene.id, wallId: offer.wallId, expectedUpdatedAt: scene.updatedAt, interaction,
      })}>
      <DoorIcon {...offer} />{busy ? t("Working…") : label}
    </button>
    <small id={hint}>{status ?? selected.label}</small>
  </div>;
}

export function reviewCommand(prompt: DoorPrompt, approve: boolean): DoorCommand {
  return {
    sceneId: prompt.sceneId, wallId: prompt.wallId, expectedUpdatedAt: prompt.sceneUpdatedAt,
    interaction: approve ? { action: "approve", requestId: prompt.id, ...(prompt.locked ? { unlock: true } : {}) } :
      { action: "decline", requestId: prompt.id },
  };
}

function DoorRequests({ prompts, submit }: { prompts: DoorPrompt[]; submit: Submit }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { run, busy, error, setError } = useInteraction(submit);
  return <>
    <button type="button" className="ghost-button review-doors" aria-haspopup="dialog"
      aria-label={"Door requests (" + prompts.length + ")"} title={t("Door requests")}
      onClick={() => { setError(""); dialog.current?.showModal(); }}>
      <Bell size={16} aria-hidden="true" /><span>{t("Door requests")}</span><b>{prompts.length}</b>
    </button>
    <dialog className="door-requests" ref={dialog} aria-label={t("Door requests")}
      onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
      <header><Bell size={18} aria-hidden="true" /><h2>{t("Door requests")}</h2>
        <button type="button" className="icon-button" aria-label={t("Close requests")} onClick={() => dialog.current?.close()}><X size={16} /></button>
      </header>
      <p>{t("Requests expire after two minutes or when the token or scene changes.")}</p>
      {error && <p role="alert">{error}</p>}
      {prompts.map((prompt) => <article key={prompt.id}>
        <strong>{prompt.playerName} · {prompt.tokenName}</strong>
        <small>{t("{0} · {1} at {2}, {3}", prompt.sceneName, prompt.kind, Math.round(prompt.x), Math.round(prompt.y))}</small>
        <div>
          <button type="button" className="primary-button" disabled={busy} onClick={() => void run(reviewCommand(prompt, true))}>
            <DoorIcon {...prompt} />{prompt.locked ? t("Unlock & open door") : verb(prompt.open, prompt.kind)}
          </button>
          <button type="button" className="ghost-button" disabled={busy} onClick={() => void run(reviewCommand(prompt, false))}>{t("Decline")}</button>
        </div>
      </article>)}
    </dialog>
  </>;
}

/** Never derive actions from wall geometry on the client. The same selection
 * drives both the decorative map handle and a keyboard/touch sized control. */
export function useDoorTools(scene: Scene, tokens: Token[], vision: VisionSnapshot | undefined, submit: Submit | undefined) {
  const [key, select] = useState("");
  const [now, setNow] = useState(Date.now);
  const offers = vision?.doorOffers;
  const prompts = vision?.doorPrompts;
  useEffect(() => {
    if (!submit) return;
    const expiries = [...(offers ?? []).flatMap((offer) => offer.request ? [offer.request.expiresAt] : []),
      ...(prompts ?? []).map((prompt) => prompt.expiresAt)].map(Date.parse).filter((at) => at > now);
    if (!expiries.length) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(...expiries) - Date.now() + 1));
    return () => window.clearTimeout(timer);
  }, [now, offers, prompts, submit]);
  if (!submit || !vision || vision.sceneId !== scene.id) return {};
  const scope = scene.id + ":" + vision.userId;
  if (prompts) {
    const live = prompts.filter((prompt) => Date.parse(prompt.expiresAt) > now);
    const here = live.filter((prompt) => prompt.sceneId === scene.id && prompt.sceneUpdatedAt === scene.updatedAt);
    if (live.length) return {
      markers: [...new Map(here.map((prompt) => [prompt.wallId, prompt])).values()].map((prompt) => marker(scene, prompt)),
      button: <DoorRequests key={"requests:" + scope} prompts={live} submit={submit} />,
    };
  }
  if (!offers || scene.updatedAt !== vision.sceneUpdatedAt) return {};
  const choices = offers.flatMap((offer): Choice[] => {
    const token = tokens.find((piece) => piece.id === offer.tokenId && piece.sceneId === scene.id && piece.updatedAt === offer.tokenUpdatedAt);
    if (!token || token.locked || token.hidden) return [];
    const at = tokenCenter(token);
    const direction = compassLabel(compassBearing(offer.x - at.x, offer.y - at.y));
    return [{ offer, key: JSON.stringify([offer.tokenId, offer.wallId]), label: token.name + " · " + direction + " " + offer.kind }];
  });
  const selected = choices.find((choice) => choice.key === key) ?? choices[0];
  if (!selected) return {};
  return {
    markers: marker(scene, selected.offer),
    button: <NearbyDoor key={"door:" + scope} scene={scene} choices={choices} selected={selected} now={now} select={select} submit={submit} />,
  };
}
