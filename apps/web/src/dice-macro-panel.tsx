import type { Actor, ChatMessage, DiceRoll } from "@open-tabletop/core";
import { ArrowLeft, Check, Copy, Dices, HardDrive, LockKeyhole, PencilLine, Pin, Plus, Search, Send, Users, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DiceMacroEditor } from "./dice-macro-editor.js";
import { DiceMacroInvite } from "./dice-macro-invite.js";
import { DiceMacroReview } from "./dice-macro-review.js";
import { PersonalMacroFiles, type MacroRecovery, type RestoreMacros } from "./personal-macro-files.js";
import {
  findMacro, invitedMacro, macroKey, macroPin, macroReference, macroVisibility, privateMacro, publicCampaignMacro, validMacroDraft,
  type MacroDraft, type MacroEntry, type MacroReference, type MacroRoll, type MacroScreen, type MacroUpdate,
} from "./dice-macro-state.js";
import { activeHotbarPage, hotbarPagePrefix, readHotbar, writeHotbar, type HotbarPage } from "./personal-hotbar-state.js";
import { errorMessage } from "./sheet-format.js";
import { useDeviceDraft } from "./use-device-draft.js";
import "./dice-macro.css";

interface PanelProps {
  draftKey?: string;
  recovery?: MacroRecovery;
  invitation?: ChatMessage;
  onInvite?(entry: MacroEntry, prompt: string): Promise<void>;
  start: MacroScreen;
  campaignId: string;
  actors: Actor[];
  selectedActorId?: string;
  entries: MacroEntry[];
  canManage: boolean;
  diceFormula: string;
  diceVisibility: DiceRoll["visibility"];
  hotbarPrefix: string;
  busy: boolean;
  onSave(update: MacroUpdate, onAccepted?: () => void): Promise<void>;
  onRestore: RestoreMacros;
  onRoll(data: MacroRoll, source?: MacroReference): Promise<void>;
  onClose(): void;
}

function PinPicker({ prefix, onChoose }: { prefix: string; onChoose(index: number, page: HotbarPage): void }) {
  const page = activeHotbarPage(prefix);
  const slots = readHotbar(hotbarPagePrefix(prefix, page));
  const [replace, setReplace] = useState<number>();
  return <div className="macro-pin">
    <p>Pin to the <strong>{page}</strong> hotbar. Use its number key to roll on this page.</p>
    <div className="macro-segment" role="group" aria-label="Pin to hotbar">
      {slots.map((pin, index) => <button type="button" key={index} aria-pressed={replace === index} data-occupied={!!pin || undefined}
        aria-label={"Slot " + (index + 1) + (pin ? " occupied" : " empty")} onClick={() => pin ? setReplace(index) : onChoose(index, page)}>
        {index + 1}{pin && <span />}
      </button>)}
    </div>
    {replace !== undefined && <button type="button" className="ghost-button" onClick={() => onChoose(replace, page)}>Replace slot {replace + 1}</button>}
  </div>;
}

function Library({ entries, onRestore, recovery, hotbarPrefix, canManage, onInvite, diceVisibility, diceFormula, navigate, notify, initialQuery }: Pick<PanelProps,
  "entries" | "onRestore" | "recovery" | "hotbarPrefix" | "canManage" | "onInvite" | "diceVisibility" | "diceFormula"> & {
  navigate(screen: MacroScreen): void;
  notify(message: string): void;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const [pin, setPin] = useState("");
  const search = query.trim().toLowerCase();
  const matches = entries.filter((entry) => (entry.name + " " + entry.formula).toLowerCase().includes(search));
  function edit(entry?: MacroEntry, copy = false) {
    const draft = entry ? { name: copy ? entry.name.slice(0, 112) + " copy" : entry.name, formula: entry.formula, visibility: entry.visibility }
      : { name: "", formula: diceFormula || "1d20", visibility: diceVisibility === "public" ? "public" as const : "gm_only" as const };
    navigate({ kind: "edit", scope: copy ? "device" : entry?.scope ?? "device", draft, source: entry && !copy ? macroReference(entry) : undefined });
  }
  return <>
    <div className="macro-search">
      <label><Search size={15} aria-hidden="true" />
        <input type="search" aria-label="Search macros" placeholder="Name or formula" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <button type="button" className="primary-button" onClick={() => edit()}><Plus size={15} aria-hidden="true" /> New macro</button>
    </div>
    <p>Review a roll here or pin it for quick use. Hotbar rolls ask for any missing inputs.</p>
    <PersonalMacroFiles entries={entries} restore={onRestore} recovery={recovery} done={() => setQuery("")} />
    {!matches.length && <p>{entries.length ? "No matching macros." : "Save your favorite dice formula or add a character field and a prompt."}</p>}
    {(["device", "campaign"] as const).map((scope) => {
      const items = matches.filter((entry) => entry.scope === scope);
      if (!items.length) return null;
      const device = scope === "device";
      const title = device ? "Personal" : "Campaign";
      const Icon = device ? HardDrive : Users;
      return <section className="macro-list" key={scope} aria-label={title + " macros"}>
        <h3><Icon size={16} aria-hidden="true" /> {title} <small>{items.length}</small></h3>
        {items.map((entry) => {
          const key = macroKey(entry);
          const canEdit = canManage || device;
          return <div className="macro-row" key={key}>
            <button type="button" className="macro-choose" aria-label={"Review " + entry.name}
              onClick={() => navigate({ kind: "review", source: macroReference(entry), visibility: macroVisibility(entry, diceVisibility), privateOnly: privateMacro(entry) })}>
              <Dices size={20} aria-hidden="true" /><span><strong>{entry.name}</strong>
                {privateMacro(entry) && <small><LockKeyhole size={12} aria-hidden="true" /> GM only</small>}
                <code>{entry.formula}</code></span>
            </button>
            {onInvite && publicCampaignMacro(entry) && <button type="button" className="icon-button macro-invite"
              aria-label={"Invite table to " + entry.name} title="Invite the table to review this roll"
              onClick={() => navigate({ kind: "invite", source: macroReference(entry) })}><Send size={15} aria-hidden="true" /></button>}
            <button type="button" className="icon-button" aria-label={"Pin " + entry.name} title="Pin to hotbar" aria-expanded={pin === key}
              onClick={() => setPin(pin === key ? "" : key)}><Pin size={15} aria-hidden="true" /></button>
            <button type="button" className="icon-button" aria-label={(canEdit ? "Edit " : "Copy ") + entry.name}
              title={canEdit ? "Edit macro" : "Copy to personal macros"} onClick={() => edit(entry, !canEdit)}>
              {canEdit ? <PencilLine size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            </button>
            {pin === key && <PinPicker prefix={hotbarPrefix} onChoose={(index, page) => {
              try {
                writeHotbar(hotbarPagePrefix(hotbarPrefix, page), index, macroPin(entry));
                setPin("");
                notify("Pinned to slot " + (index + 1) + " on " + page);
              } catch { notify("Unable to save a hotbar slot in this browser."); }
            }} />}
          </div>;
        })}
      </section>;
    })}
  </>;
}

export function DiceMacroPanel(props: PanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [screen, setScreen] = useState(props.start);
  // A copy of another macro or an edit to a campaign definition never enters the new-macro draft.
  const draftKey = screen.kind === "edit" && !screen.source && !screen.draft.name ? props.draftKey : undefined;
  const valid = (value: unknown): value is MacroDraft => validMacroDraft(value, props.canManage);
  const [edits, setEdits, device] = useDeviceDraft<MacroDraft | undefined>(draftKey, undefined, valid,
    (value) => valid(value) ? value : undefined);
  const [discard, setDiscard] = useState<"close" | "back">();
  const [draftMissing, setDraftMissing] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const source = screen.kind !== "library" ? screen.source : undefined;
  const current = source && source.scope !== "inline" ? findMacro(props.entries, source) : undefined;
  const stale = source && source.scope !== "inline" && current?.updatedAt !== source.updatedAt;
  const invitationId = screen.kind === "review" ? screen.inviteMessageId : undefined;
  const expired = invitationId ? stale || !current || props.invitation?.id !== invitationId ||
    invitedMacro(props.campaignId, props.invitation, props.entries) !== current :
    screen.kind === "invite" && (stale || !props.onInvite || !publicCampaignMacro(current));
  const title = screen.kind === "library" ? "Dice macros" : screen.kind === "review" ? "Review roll" :
    screen.kind === "invite" ? "Invite the table" : screen.source ? "Edit macro" : "New macro";

  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [screen, stale, expired]);

  function navigate(next: MacroScreen, message = "") {
    if (!draftKey) setEdits(undefined);
    setDiscard(undefined);
    setDraftMissing(false);
    setError("");
    setStatus(message);
    setScreen(next);
  }
  function leave(destination: "close" | "back", decision?: "keep" | "discard" | "leave") {
    if (props.busy) return;
    if (edits && !decision && (!stale || current)) return setDiscard(destination);
    if (decision === "keep" && !device.hasStoredCopy()) {
      setDiscard(undefined);
      setDraftMissing(true);
      return setError("The saved draft changed or storage is unavailable. Keep editing or copy your work before closing.");
    }
    if (decision === "discard" && !device.discard(undefined)) {
      setError("");
      setDraftMissing(false);
      return;
    }
    if (destination === "close") props.onClose();
    else navigate({ kind: "library" });
  }
  async function act(run: () => Promise<void>) {
    setError("");
    try { await run(); }
    catch (failure) { setError(errorMessage(failure)); }
  }
  function reload(entry: MacroEntry) {
    if (screen.kind === "review") navigate({ ...screen, source: macroReference(entry), visibility: macroVisibility(entry, screen.visibility) });
    else navigate({ kind: "edit", scope: entry.scope, source: macroReference(entry),
      draft: { name: entry.name, formula: entry.formula, visibility: entry.visibility } });
  }
  return createPortal(<dialog className="dice-macros" ref={dialog} aria-modal="true" aria-label="Dice macros"
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => {
      event.preventDefault();
      if (discard) setDiscard(undefined);
      else leave("close");
    }}>
    <header>
      {screen.kind === "library" ? <Dices size={20} aria-hidden="true" /> :
        <button type="button" className="icon-button" disabled={props.busy} onClick={() => leave("back")} aria-label="Back to macros"><ArrowLeft size={17} /></button>}
      <h2 ref={heading} tabIndex={-1}>{title}</h2>
      <button type="button" className="icon-button" disabled={props.busy} aria-label="Close dice macros" onClick={() => leave("close")}><X size={17} /></button>
    </header>
    {status && <div className="macro-notice" role="status"><Check size={14} aria-hidden="true" /> {status}</div>}
    <div className="macro-scroll" ref={scroll} inert={props.busy}>
      {expired ? <div className="macro-changed" role="alert">
        <p>This invitation is no longer available. A GM can share the current public macro from the library.</p>
        <button type="button" className="ghost-button" onClick={() => leave("back")}>Open library</button>
      </div> : stale ? <div className="macro-changed" role="alert">
        <p>{current ? "The macro changed. Check the latest version before continuing." : "This macro is no longer available."}</p>
        {current && edits && <>
          <p>Copy your unsaved expression before reloading.</p>
          <label>{edits.name}<textarea aria-label="Unsaved formula" rows={2} value={edits.formula} readOnly /></label>
        </>}
        {current && <button type="button" className="ghost-button" onClick={() => reload(current)}>
          {edits ? "Discard edits and load latest version" : "Load latest version"}
        </button>}
      </div> : <>
        {screen.kind === "library" && <Library {...props} initialQuery={screen.query} navigate={navigate} notify={setStatus} />}
        {screen.kind === "invite" && current && <DiceMacroInvite entry={current} busy={props.busy}
          post={(prompt) => void act(async () => {
            await props.onInvite!(current, prompt);
            props.onClose();
          })} />}
        {screen.kind === "edit" && !draftMissing && device.notice}
        {screen.kind === "edit" && <DiceMacroEditor {...props} screen={screen} edits={edits} onChange={(values) => { setEdits(values); setDraftMissing(false); setDiscard(undefined); setError(""); }}
          onSave={(update) => void act(async () => {
            // Keep the fields visible while the library refreshes, even after clearing the saved draft.
            let cleared = !draftKey;
            await props.onSave(update, () => {
              if (draftKey) cleared = device.reset(edits);
            });
            navigate({ kind: "library" }, update.fields ? "Macro saved" : "Macro deleted");
            if (!cleared) setError("A draft may still be on this device. Review it before saving another macro.");
          })} />}
        {invitationId && <div className="macro-result"><small>Table invitation</small><p>{props.invitation?.body}</p></div>}
        {screen.kind === "review" && <DiceMacroReview {...props} source={screen.source.scope === "inline" ? screen.source : current!}
          visibility={screen.visibility} privateOnly={screen.privateOnly} inviteMessageId={invitationId}
          onRoll={(data) => void act(() => props.onRoll(data, screen.source.scope === "inline" ? undefined : screen.source))} />}
      </>}
    </div>
    {error && <p className="macro-error" role="alert">{error}</p>}
    {discard && <div className="macro-discard" role="alert">
      <p>{device.status === "failed" || device.status === "conflict"
        ? "Leaving drops unsaved changes. Copy them first."
        : "Discard unsaved changes?"}</p>
      <button className="ghost-button" type="button" onClick={() => setDiscard(undefined)}>Keep editing</button>
      {!draftMissing && (device.status === "saved" || device.status === "restored") &&
        <button className="ghost-button" type="button" onClick={() => leave(discard, "keep")}>Keep draft</button>}
      {(device.status === "failed" || device.status === "conflict") &&
        <button className="ghost-button" type="button" onClick={() => leave(discard, "leave")}>Leave without deleting</button>}
      {device.status !== "conflict" &&
        <button className="ghost-button" type="button" onClick={() => leave(discard, "discard")}>Discard</button>}
    </div>}
  </dialog>, document.body);
}
