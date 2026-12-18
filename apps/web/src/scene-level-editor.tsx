import { browserUuid } from "./browser-uuid.js";
import {
  levelPartyMember, linkedFloors, pairedLink, type Scene, type SceneLevelCommand, type SceneLevelLink, type Token,
} from "@open-tabletop/core";
import { ArrowRight, ArrowUpDown, Check, DoorStairwell, Lock, Orbit, Pencil, Plus, Trash2, Undo2, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AreaRecovery, canResumePassage, editableArea, isPassageDraft, storedArea, type PassageDraft } from "./scene-area-draft.js";
import { foregroundFrameValid } from "./scene-foreground-geometry.js";
import { initialLevelArea, levelArea, LevelEndpoint } from "./scene-level-endpoint.js";
import type { LevelToolsProps } from "./scene-level-tools.js";
import { errorMessage } from "./sheet-format.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft, type DeviceDraftStatus } from "./use-device-draft.js";

type EditorProps = LevelToolsProps & {
  levelScenes: Scene[];
  draftKey?: string;
  onClose(): void;
};
type View = { kind: "home" } | { kind: "edit"; link?: SceneLevelLink } | { kind: "travel"; link: SceneLevelLink };
type Submit = (command: SceneLevelCommand) => void;
const defaultLabels = { stairs: ["Stairs", "Return stairs"], portal: ["Portal", "Return portal"] } as const;

export function canUndoCrossing(scene: Scene, floors: Scene[], tokens: Token[]): boolean {
  const undo = scene.levels?.undo;
  return Boolean(undo && (!undo.activated || floors.some((floor) => floor.active && floor.id === undo.toSceneId)) &&
    [undo.fromSceneId, undo.toSceneId].every((id) => floors.some((floor) =>
      floor.id === id && floor.updatedAt === undo.at && floor.levels?.undo?.id === undo.id)) &&
    undo.tokens.every(({ id }) => tokens.some((token) => token.id === id && token.sceneId === undo.toSceneId &&
      token.updatedAt === undo.at && !token.locked && !token.hidden)));
}

export default function SceneLevelEditor(props: EditorProps) {
  const { scene, levelScenes, onClose, onSelectLevel, onCreateLevel, canMoveLevelParty, canActivateLevel } = props;
  const floors = levelScenes.filter((floor) => floor.campaignId === scene.campaignId);
  const destinations = floors.filter((floor) => floor.id !== scene.id);
  const connected = linkedFloors(floors, scene);
  const live = [...connected.values()].some((floor) => floor.active);
  const links = scene.levels?.links ?? [];
  const seats = new Set(props.presentationMembers?.filter((member) => member.active && member.role === "player").map((member) => member.user.id));
  const member = levelPartyMember(props.actors, scene.campaignId, seats);
  const party = props.tokens.filter((token) => token.sceneId === scene.id && member(token));
  const undo = scene.levels?.undo;
  const inverse = undo && canMoveLevelParty && (!undo.activated || canActivateLevel) && canUndoCrossing(scene, floors, props.tokens);
  const [draft, write, device] = useDeviceDraft<PassageDraft | undefined>(props.draftKey, undefined, isPassageDraft);
  const removal = useDraftDiscard(device, draft, undefined);
  const [view, setView] = useState<View>(() => !draft && !links.length && destinations.length ? { kind: "edit" } : { kind: "home" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const travelTo = view.kind === "travel" && destinations.find((floor) => floor.id === view.link.destinationSceneId);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function show(next: View) {
    setView(next);
    setError("");
    dialog.current?.scrollTo(0, 0);
  }
  function home() { show({ kind: "home" }); }
  async function save(command?: SceneLevelCommand) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (command) await props.onLevelCommand(scene, command);
      else await onCreateLevel?.();
      if (command?.action === "connect" || command?.action === "remove") {
        if (draft) device.reset(undefined);
        home();
      } else onClose();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <dialog className="level-editor" aria-label="Levels" ref={dialog}
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header>
      <DoorStairwell size={20} aria-hidden="true" />
      <h2>{view.kind === "home" ? "Levels" : view.kind === "edit" ? view.link ? "Edit passage" : "Add passage" : "Move party"}</h2>
      <button type="button" className="ghost-button" aria-label="Close levels" disabled={busy} onClick={onClose}><X size={17} /></button>
    </header>
    <fieldset disabled={busy}>
      {view.kind === "home" && <>
        <h3>{scene.name}</h3>
        {removal.notice}
        {draft && <AreaRecovery kind="passage" discard={() => { if (removal.discard()) home(); }}
          resume={canResumePassage(scene, destinations, draft)
            ? () => show({ kind: "edit", link: links.find((item) => item.id === draft.id) }) : undefined} />}
        {connected.size > 1 && <>
          <nav aria-label="Floors at this location">
            {floors.filter((floor) => connected.has(floor.id)).map((floor) => <button className="ghost-button" type="button" key={floor.id}
              aria-label={`View ${floor.name}`} aria-current={scene.id === floor.id ? "page" : undefined} disabled={floor.id === scene.id}
              onClick={() => { if (onSelectLevel?.(floor.id, floor.worldId)) onClose(); }}>
              <span>{floor.name}</span>{floor.active && <small>Live</small>}
            </button>)}
          </nav>
          <p>{live ? "View another floor privately. Move the party through a passage when everyone is ready." : "You can prep these floors privately. Activate one of them to start travelling."}</p>
        </>}
        {links.length === 0 && <p>Connect two scenes with a stairway or portal. Each floor keeps its own map, fog and lighting.</p>}
        {links.map((link) => {
          const target = destinations.find((floor) => floor.id === link.destinationSceneId);
          if (!target) return null;
          return <div className="level-row" key={link.id}>
            {link.kind === "portal" ? <Orbit size={20} /> : <ArrowUpDown size={20} />}
            <div>
              <strong>{link.label} <ArrowRight size={12} aria-hidden="true" /> {target.name}</strong>
              <small>{link.audience === "players" ? "Players can cross" : "GM only"}</small>
            </div>
            <button className="ghost-button" type="button" disabled={!!draft} aria-label={`Edit ${link.label}`} onClick={() => show({ kind: "edit", link })}>
              <Pencil size={14} /> Edit
            </button>
            {live && canMoveLevelParty && <button className="primary-button" type="button" onClick={() => show({ kind: "travel", link })}>
              <Users size={15} /> Move party
            </button>}
          </div>;
        })}
        {inverse && <button type="button" className="ghost-button" onClick={() => void save({
          action: "undo", transferId: undo.id, expectedUpdatedAt: scene.updatedAt,
        })}><Undo2 size={15} /> Undo crossing</button>}
        {!destinations.length && <p>Start with a second scene. A draft stays private until you open a passage or make it live.</p>}
        <div className="level-actions">
          {onCreateLevel && <button type="button" className="ghost-button" onClick={() => void save()}><Plus size={15} /> Create draft floor</button>}
          {destinations.length > 0 && !draft && <button type="button" className="primary-button" onClick={() => show({ kind: "edit" })}><Plus size={15} /> Add passage</button>}
        </div>
      </>}
      {view.kind === "edit" && destinations.length > 0 && <PassageForm scene={scene} destinations={destinations} assets={props.assets} tokens={props.tokens}
        draft={draft} write={write} status={device.status}
        selectedToken={party.find((token) => props.selectedTokenIds.includes(token.id))} link={view.link} onSubmit={save} onCancel={home} />}
      {view.kind === "travel" && travelTo && <PartyForm scene={scene} destination={travelTo} link={view.link} party={party}
        canActivate={Boolean(canActivateLevel)} onSubmit={save} onCancel={home} />}
      {((view.kind === "travel" && !travelTo) || (view.kind === "edit" && !destinations.length)) && <p role="alert">The other floor is no longer available. Close this window and reopen Levels.</p>}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Updating floors…</p>}
    </fieldset>
  </dialog>;
}

interface PassageProps extends Pick<EditorProps, "scene" | "tokens" | "assets"> {
  destinations: Scene[];
  link?: SceneLevelLink;
  selectedToken?: Token;
  draft?: PassageDraft;
  write(value: PassageDraft): void;
  status: DeviceDraftStatus;
  onSubmit: Submit;
  onCancel(): void;
}

function PassageForm({ scene, destinations, link, selectedToken, assets, tokens, draft, write, status, onSubmit, onCancel }: PassageProps) {
  // Keep both revisions from the start of the edit. A realtime refresh must
  // never give the draft permission to overwrite somebody else's changes.
  const [source] = useState(scene);
  const [initial] = useState<PassageDraft>(() => {
    if (draft) return draft;
    const destination = destinations.find((floor) => floor.id === link?.destinationSceneId) ?? destinations[0]!;
    const kind = link?.kind ?? "stairs";
    const reverse = link && pairedLink(source, link, destination);
    return {
      id: link?.id ?? browserUuid(), existing: !!link, revision: source.updatedAt, kind, publicLink: link?.audience === "players",
      destinationId: destination.id, destinationCreatedAt: destination.createdAt, destinationRevision: destination.updatedAt,
      entry: link ? levelArea(link) : initialLevelArea(scene, defaultLabels[kind][0], selectedToken),
      exit: reverse ? levelArea(reverse) : initialLevelArea(destination, defaultLabels[kind][1]),
    };
  });
  const [removing, setRemoving] = useState(false);
  const form = draft ?? initial;
  const { id, kind, publicLink } = form;
  const entry = editableArea(form.entry);
  const exit = editableArea(form.exit);
  const destination = destinations.find((floor) => floor.id === form.destinationId);
  if (!destination) return <>
    <p role="alert">The other floor is no longer available.</p>
    <button type="button" className="ghost-button" onClick={onCancel}>Back</button>
  </>;
  const stale = !canResumePassage(scene, destinations, form);
  const valid = !stale && entry.label.trim() && exit.label.trim() && foregroundFrameValid(entry, source) && foregroundFrameValid(exit, destination);
  const revisions = { expectedUpdatedAt: form.revision, expectedDestinationUpdatedAt: form.destinationRevision, linkId: id };

  function chooseKind(next: SceneLevelLink["kind"]) {
    if (next === kind) return;
    write({ ...form, kind: next,
      entry: entry.label === defaultLabels[kind][0] ? { ...form.entry, label: defaultLabels[next][0] } : form.entry,
      exit: exit.label === defaultLabels[kind][1] ? { ...form.exit, label: defaultLabels[next][1] } : form.exit,
    });
  }

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (valid && !removing) onSubmit({ ...revisions, action: "connect", destinationSceneId: destination.id,
      kind, audience: publicLink ? "players" : "gm", entry: levelArea(entry), exit: levelArea(exit) });
  }}>
    <div className="level-pair">
      <label>Other floor<select disabled={Boolean(link) || stale} value={destination.id} onChange={(event) => {
        const floor = destinations.find((candidate) => candidate.id === event.target.value);
        if (floor) write({ ...form, destinationId: floor.id, destinationCreatedAt: floor.createdAt,
          destinationRevision: floor.updatedAt, exit: initialLevelArea(floor, exit.label) });
      }}>
        {destinations.map((floor) => <option key={floor.id} value={floor.id}>{floor.name}</option>)}
      </select></label>
      <div className="level-kind" role="group" aria-label="Passage type">
        <button type="button" className="ghost-button" aria-pressed={kind === "stairs"} onClick={() => chooseKind("stairs")}><ArrowUpDown size={16} /> Stairs</button>
        <button type="button" className="ghost-button" aria-pressed={kind === "portal"} onClick={() => chooseKind("portal")}><Orbit size={16} /> Portal</button>
      </div>
    </div>
    <p id="level-position-help">Set both ends of this two-way passage. Click to place, drag to draw or move. Arrow keys move the area. Shift + arrows resize it.</p>
    <div className="level-pair">
      <LevelEndpoint title="Entrance" scene={source} assets={assets} tokens={tokens} value={entry} onChange={(value) => write({ ...form, entry: storedArea(value) })} />
      <LevelEndpoint title="Landing" scene={destination} assets={assets} tokens={tokens} value={exit} onChange={(value) => write({ ...form, exit: storedArea(value) })} />
    </div>
    <label className="level-check">
      <input type="checkbox" checked={publicLink} onChange={(event) => write({ ...form, publicLink: event.target.checked })} /> Allow players to cross
    </label>
    <p>{publicLink ? "Players see a choice when their token enters a visible passage. Crossing reveals the other floor through their own vision." : "Only a GM can move characters through this passage. The labels stay private."}</p>
    {stale && <p role="alert">A floor changed. Go back and start a new edit.</p>}
    <DeviceDraftNotice status={status} />
    <div className="level-actions">
      {link && !removing && <button className="ghost-button" type="button" disabled={stale} onClick={() => setRemoving(true)}><Trash2 size={15} /> Remove passage</button>}
      {removing ? <>
        <strong>Remove both ends of this passage?</strong>
        <button type="button" className="ghost-button" onClick={() => setRemoving(false)}>Keep passage</button>
        <button type="button" className="ghost-button" disabled={stale} onClick={() => onSubmit({ ...revisions, action: "remove" })}>Remove both ends</button>
      </> : <>
        <button type="button" className="ghost-button" onClick={onCancel}>Back</button>
        <button type="submit" className="primary-button" disabled={!valid}><Check size={16} /> Save passage</button>
      </>}
    </div>
  </form>;
}

function PartyForm({ scene, destination, party, link, canActivate, onSubmit, onCancel }: {
  scene: Scene; destination: Scene; party: Token[]; link: SceneLevelLink; canActivate: boolean; onSubmit: Submit; onCancel(): void;
}) {
  const [start] = useState({ scene, destination, party });
  const [picked, pick] = useState(() => new Set(party.filter((token) => !token.locked).map((token) => token.id)));
  const [activate, setActivate] = useState(true);
  const travellers = start.party.filter((token) => picked.has(token.id));
  const changed = scene.updatedAt !== start.scene.updatedAt || destination.updatedAt !== start.destination.updatedAt ||
    party.length !== start.party.length || start.party.some((token) => party.find((current) => current.id === token.id)?.updatedAt !== token.updatedAt);
  const canSwitch = canActivate && start.scene.active && travellers.length === start.party.length && travellers.length > 0;
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (changed || !travellers.length || travellers.length > 32) return;
    onSubmit({
      action: "travel", linkId: link.id, expectedUpdatedAt: start.scene.updatedAt,
      expectedDestinationUpdatedAt: start.destination.updatedAt, activate: canSwitch && activate,
      tokens: travellers.map((token) => ({ id: token.id, expectedUpdatedAt: token.updatedAt })),
    });
  }}>
    <h3>{link.label} <ArrowRight size={16} /> {destination.name}</h3>
    <p>Move the selected characters from anywhere on this floor to the landing. Each player follows their own character.</p>
    {start.party.map((token) => <label key={token.id} className="level-check">
      <input type="checkbox" disabled={token.locked} checked={picked.has(token.id)} onChange={(event) => {
        const next = new Set(picked);
        if (event.target.checked) next.add(token.id); else next.delete(token.id);
        pick(next);
      }} />
      {token.name} {token.locked && <><Lock size={13} /> Locked</>}
    </label>)}
    {!start.party.length && <p>No visible player characters on this floor. Give a player control of a token on the player layer to bring them along.</p>}
    {canActivate && start.scene.active && <label className="level-check">
      <input type="checkbox" disabled={!canSwitch} checked={canSwitch && activate} onChange={(event) => setActivate(event.target.checked)} />
      Switch the active table
    </label>}
    {start.party.length > 0 && <p>{canSwitch && activate ? "Spectators and the shared display also follow the party." : "Keep the active floor for everyone who stays behind and the shared display."}</p>}
    {changed && <p role="alert">The party or a floor changed. Go back and check the travellers again.</p>}
    {travellers.length > 32 && <p role="alert">Choose up to 32 travellers at once.</p>}
    <div className="level-actions">
      <button type="button" className="ghost-button" onClick={onCancel}>Back</button>
      <button type="submit" className="primary-button" disabled={changed || !travellers.length || travellers.length > 32}>
        <Users size={15} /> Move {travellers.length} {travellers.length === 1 ? "character" : "characters"}
      </button>
    </div>
  </form>;
}
