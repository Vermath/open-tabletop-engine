import type { CallAvailability } from "@open-tabletop/core";
import { AudioLines, ChevronDown, ChevronUp, CornerUpLeft, Grip, GripVertical, LockKeyhole, Mic, MicOff, Phone, PhoneOff, Radio, UsersRound, Video, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CampaignMemberInfo } from "../api.js";
import { devicePreferenceKeyForSeat } from "../table-seat.js";
import { useMovablePanel } from "../movable-panel.js";
import { Capture } from "./capture.js";
import type { TableCallLink } from "./link.js";
import { MediaTile } from "./media-tile.js";
import { CallSession, type CallView } from "./session.js";
import "./panel.css";

interface Props {
  link: TableCallLink;
  seat: CampaignMemberInfo;
  campaign: string;
  available: CallAvailability;
  reveal?: number;
}

function Lobby({ available, session }: { available: CallAvailability; session: CallSession }) {
  const compatible = typeof RTCPeerConnection === "function" && typeof MediaStream === "function";
  return <div className="call-lobby">
    <div className="call-emblem" aria-hidden="true"><AudioLines size={38} /></div>
    <strong>{available.publicCount ? available.publicCount + " at the table" : "Start a table call"}</strong>
    <p>Up to {available.capacity} people. Your microphone and camera stay off until you turn them on.</p>
    <div>
      <Radio size={17} aria-hidden="true" />
      <span>{available.mode === "relay"
        ? "Calls use the host’s relay. Other players don’t receive your network address."
        : "Other players may see your network address when you connect directly."}
      {available.hosts.length > 0 && <> Connection services include <strong>{available.hosts.join(", ")}</strong>.</>}
      </span>
    </div>
    {compatible ? <button className="primary-button" type="button" onClick={() => session.join()}><Phone size={16} /> Join muted</button>
      : <p role="alert">This browser doesn’t support WebRTC. Try a current browser.</p>}
  </div>;
}

type Conversation = { session: CallSession; room: NonNullable<CallView["room"]>; invite?: CallView["invite"] };

function Audience({ room, invite, session }: Conversation) {
  const [select, setSelect] = useState(false);
  const [guests, setGuests] = useState<string[]>([]);
  const others = room.peers.filter((peer) => peer.id !== room.id);
  const invited = others.map((peer) => peer.id).filter((id) => guests.includes(id));
  if (room.private) return <div className="call-aside">
    <p role="status">{room.inviting ? "Waiting on " + room.inviting + (room.inviting === 1 ? " invitation" : " invitations") :
      others.length ? "Only people shown here can hear this conversation." : "You’re alone in this private conversation."}</p>
    <button type="button" className="ghost-button" onClick={() => session.returnToTable()}><CornerUpLeft size={15} /> Return muted to table</button>
  </div>;
  if (invite) return <div className="call-aside">
    <div role="alert"><strong>{invite.host}</strong> invited you to a private conversation.
      {invite.guests.length > 0 && <> Also invited {invite.guests.join(", ")}.</>}
      {" "}Joining stops all your devices.</div>
    <div className="button-row">
      <button className="primary-button" type="button" onClick={() => session.answer(true)}>Join privately</button>
      <button className="ghost-button" type="button" onClick={() => session.answer(false)}>Decline</button>
    </div>
  </div>;
  if (!others.length) return <p role="status">Your seat is open. Others can join from Table call.</p>;
  if (!select) return <button className="ghost-button" type="button" onClick={() => setSelect(true)}>
    <LockKeyhole size={14} /> Private conversation
  </button>;
  return <fieldset className="call-aside">
    <legend>Who should join you?</legend>
    {others.map(({ id, name }) => <label className="call-check" key={id}>
      <input type="checkbox" value={id} checked={guests.includes(id)} onChange={(event) =>
        setGuests(event.currentTarget.checked ? [...guests, id] : guests.filter((key) => key !== id))} />
      {name}
    </label>)}
    <p>You’ll leave the main conversation and join muted. Each guest chooses whether to follow.</p>
    <div className="button-row">
      <button className="primary-button" type="button" disabled={!invited.length} onClick={() => session.aside(invited)}>Invite and move</button>
      <button className="ghost-button" type="button" onClick={() => { setSelect(false); setGuests([]); }}>Cancel</button>
    </div>
  </fieldset>;
}

function Participants({ room, session, view, seat }: Conversation & { view: CallView; seat: CampaignMemberInfo }) {
  const failed = room.peers.some(({ id }) => {
    const peer = session.peer(id);
    return peer?.status === "negotiation-error" || peer?.status === "failed";
  });
  return <>
    <div className="call-people">
      {room.peers.map((peer) => <MediaTile key={peer.id}
        mixKey={peer.id !== room.id ? devicePreferenceKeyForSeat("call-mix", seat, peer.userId) : undefined}
        peer={peer.id === room.id ? { ...peer, ...view.devices.media } : peer}
        preview={peer.id === room.id ? view.devices.preview : undefined} connection={session.peer(peer.id)} />)}
    </div>
    {failed && <p role="alert">Some seats couldn’t connect. Leave and rejoin, or ask the host to configure a TURN relay.</p>}
  </>;
}

export default function CallPanel({ link, campaign, available, reveal, seat }: Props) {
  const pushToTalkKey = devicePreferenceKeyForSeat("call-push", seat);
  const session = useMemo(() => new CallSession(link, pushToTalkKey), [link, pushToTalkKey]);
  const view = useSyncExternalStore(session.subscribe, session.snapshot);
  const { room, phase, invite, devices, message } = view;
  const panel = useMovablePanel(() => ({ x: window.innerWidth - 394, y: 64 }), { width: 378, height: 520 }, { minWidth: 285, minHeight: 250 });
  const { collapsed, setCollapsed } = panel;
  const heading = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const connected = phase === "connected";
  const action = phase === "ready" ? "Close table call" : "Leave table call";
  function dismiss() {
    session.leave();
    link.dismiss();
  }
  useEffect(() => session.attach(), [session]);
  useEffect(() => {
    setCollapsed(false);
    heading.current?.focus({ preventScroll: true });
  }, [reveal, setCollapsed]);
  useEffect(() => {
    if (invite) setCollapsed(false);
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [room?.id, invite, setCollapsed]);
  useEffect(() => {
    if (collapsed) session.devices.hold(false);
  }, [collapsed, session]);

  return <aside className="table-call movable-panel" aria-label="Table call" data-private={room?.private || undefined}
    style={panel.style} {...panel.panelProps} onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key !== "Escape") return;
      if (phase === "ready") dismiss();
      else setCollapsed(true);
    }}>
    <header className="floating-panel-header" ref={heading} tabIndex={-1} {...panel.dragHandleProps}>
      <GripVertical className="floating-panel-drag-icon" size={16} aria-hidden="true" />
      <div className="call-title">
        <span>{room?.private ? <LockKeyhole size={13} /> : <UsersRound size={14} />}
          {room?.private ? "Private" : "Table call"} {room && "· " + room.peers.length}
        </span>
        <strong title={campaign}>{campaign}</strong>
      </div>
      {connected && <>
        {devices.media.video !== "off" && <button className="icon-button" type="button" aria-label="Stop sending video"
          title="Stop sending video" onClick={() => session.devices.stop("video")}><Video size={16} /></button>}
        {devices.media.mic ? <button className="icon-button" type="button" aria-label="Silence your microphone"
          title="Silence your microphone" onClick={() => session.devices.stop("audio")}><Mic size={16} /></button>
          : <MicOff className="call-muted" role="img" aria-label="Your microphone is muted" size={15} />}
      </>}
      <button className="icon-button" type="button" aria-label={collapsed ? "Expand table call" : "Minimize table call"}
        title={collapsed ? "Expand" : "Minimize"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        {collapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
      </button>
      <button className="icon-button end-table-call" type="button" aria-label={action} title={action} onClick={dismiss}>
        {phase === "ready" ? <X size={17} /> : <PhoneOff size={17} />}
      </button>
    </header>
    <div className="call-scroll" ref={scroll}>
      {message && <p role="alert">{message}</p>}
      {phase === "ready" && <Lobby session={session} available={available} />}
      {phase === "waiting" && <p role="status">Connecting to the table…</p>}
      {room && <>
        <Audience key={room.id} room={room} session={session} invite={invite} />
        <Participants seat={seat} room={room} session={session} view={view} />
      </>}
    </div>
    {room && <Capture key={room.id} devices={session.devices} view={devices} />}
    <button className="floating-panel-resize-handle" type="button" aria-label="Resize table call" title="Resize panel" {...panel.resizeHandleProps}>
      <Grip size={13} />
    </button>
  </aside>;
}
