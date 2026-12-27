import { Boxes, Download, Link2Off, RefreshCw, UserPlus, Users, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DesktopPreloadApi, DesktopStatus } from "./desktop-api.js";
import { titleCaseLabel } from "./sheet-format.js";
import "./desktop-host.css";

interface Props {
  desktop: DesktopPreloadApi;
  inviteToken: string;
  onStatus(message: string): void;
  onError(error: unknown): void;
}

/** Only the Electron preload supplies this bridge. Polling stays local to the host controls. */
export function DesktopHost(props: Props) {
  const controls = useDesktopHost(props);
  return <DesktopHostPanel {...controls} />;
}

export function useDesktopHost({ desktop, inviteToken, onStatus, onError }: Props) {
  const [status, update] = useState<DesktopStatus>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const next = await desktop.getDesktopStatus();
        if (active) update(next);
      } catch (error) {
        if (active) onError(error);
      }
    };
    void poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [desktop, onError]);

  async function share(stop: boolean, cloudflare = false) {
    setBusy(true);
    if (cloudflare && !stop) update(value => value && {
      ...value, relay: { state: "starting", provider: "cloudflare", relayBaseUrl: "https://trycloudflare.com" }
    });
    try {
      const next = stop ? await desktop.stopInternetShare()
        : await desktop.startInternetShare(cloudflare ? { provider: "cloudflare" } : undefined);
      update(next);
      if (stop) onStatus("Internet sharing stopped");
      else if (next.relay.state === "connected") onStatus("Internet sharing started");
    } catch (error) {
      if (cloudflare) update(status);
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    if (!desktop.installCloudflare) return;
    setBusy(true);
    update(value => value && { ...value, cloudflare: { ...value.cloudflare, state: "installing", receivedBytes: 0, problem: undefined } });
    try {
      const next = await desktop.installCloudflare();
      update(next);
      if (next.cloudflare?.state === "ready") onStatus("Cloudflare is ready. Choose Share when you want to go online.");
    } catch (error) {
      update(status);
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      const link = await desktop.copyInviteLink(inviteToken);
      onStatus(!link ? "Start sharing before copying an invite link"
        : !inviteToken ? "Table link copied for returning players" : "Invite link copied");
    } catch (error) {
      onError(error);
    }
  }

  async function retire() {
    if (!desktop.retireShareAddress) return;
    setBusy(true);
    try {
      update(await desktop.retireShareAddress());
      onStatus("The old link no longer works. Share to create a new one.");
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  return {
    status, busy, onShare: share, onRetire: desktop.retireShareAddress && retire,
    onInstall: desktop.installCloudflare && install, hasInvite: !!inviteToken, onCopy: copy,
    onOpenFolder: () => desktop.openDataFolder().catch(onError),
    onExport: () => desktop.exportLogs().then(path => onStatus(`Logs exported to ${path}`)).catch(onError),
    onRefresh: () => desktop.getDesktopStatus().then(update).catch(onError),
  };
}

type OptionalControls = "onRetire" | "onInstall" | "hasInvite";
type PanelProps = Omit<ReturnType<typeof useDesktopHost>, OptionalControls> & Partial<Pick<ReturnType<typeof useDesktopHost>, OptionalControls>>;

/** A plain description of whether players can reach the table right now. */
function shareMessage(state: string, addressChanged?: boolean) {
  if (state === "reconnecting") return "The connection dropped. Reconnecting with the same link. Players can keep the table open.";
  if (state === "connected" && addressChanged) return "The previous link is no longer available. Send players this new link.";
  return "";
}

export function DesktopHostPanel({ status, busy, onShare, onRetire, onInstall, hasInvite, onCopy, onOpenFolder, onExport, onRefresh }: PanelProps) {
  const state = status?.relay.state ?? "stopped";
  const connected = state === "connected";
  const sharing = connected || state === "starting" || state === "reconnecting";
  const [method, setMethod] = useState<string>();
  const quick = (sharing ? status?.relay.provider : method ?? status?.relay.provider) === "cloudflare";
  const setup = quick && !sharing ? status?.cloudflare : undefined;
  const needsInstall = setup && setup.state !== "ready";
  const starting = quick && state === "starting";
  const message = shareMessage(state, status?.relay.addressChanged);
  const link = status?.relay.publicUrl;
  const canCopy = link && (connected || (!quick && state === "reconnecting"));
  const [confirming, setConfirming] = useState(false);
  const reminder = useId();
  const progress = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);

  // Disabling the active button normally drops focus out of the Tools menu.
  useLayoutEffect(() => {
    if (!busy && document.activeElement === progress.current) {
      (connected && link ? copy.current : toggle.current)?.focus();
    }
  }, [busy, connected, link]);

  return <section className="desktop-host-panel" aria-label="Desktop host" data-keep-tools-open>
    <div className="desktop-host-heading">
      <strong>Desktop host</strong>
      <span ref={progress} role="status" tabIndex={-1}>{titleCaseLabel(state)}</span>
    </div>
    {status?.cloudflare && onInstall && !sharing && <label className="desktop-host-method">Share via
      <select value={quick ? "cloudflare" : "relay"} disabled={busy} onChange={event => {
        setConfirming(false);
        setMethod(event.target.value);
      }}>
        <option value="relay">OpenTabletop relay</option>
        <option value="cloudflare">Cloudflare Tunnel</option>
      </select>
    </label>}
    {setup && <div className="desktop-cloudflare">
      <p><strong>Quick Tunnel</strong> · No account or router setup. Share makes your sign-in page public until you stop. Each session gets a new link.</p>
      {needsInstall && setup.state !== "unavailable" && <>
        <p>Get cloudflared {setup.version} from GitHub{setup.downloadBytes ? " (" + Math.ceil(setup.downloadBytes / 1e6) + " MB)" : ""}. Installing won’t start sharing.</p>
        <button type="button" ref={toggle} disabled={busy || setup.state === "installing"} className="primary-button"
          onClick={event => {
            if (event.detail === 0) progress.current?.focus();
            void onInstall?.();
          }}>
          {setup.state === "installing" ? "Installing…" : setup.problem ? "Retry install" : "Install cloudflared"}
        </button>
        {setup.state === "installing" && <progress max={setup.downloadBytes} value={setup.receivedBytes} aria-label="Downloading cloudflared" />}
      </>}
      {setup.problem && <p role="alert">{setup.problem}</p>}
      <p><a href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/"
        target="_blank" rel="noopener noreferrer">Quick Tunnel limits</a> · <a href="https://www.cloudflare.com/website-terms/" target="_blank" rel="noopener noreferrer">Terms</a></p>
    </div>}
    {!needsInstall && <div className="desktop-host-actions">
      <button ref={toggle} className={sharing ? "ghost-button" : "primary-button"} type="button" disabled={busy && !starting}
        aria-describedby={connected ? reminder : undefined} title={sharing ? "Stop internet sharing" : "Share this table online"}
        onClick={event => {
          if (event.detail === 0) progress.current?.focus();
          void onShare(sharing, quick);
        }}>
        {sharing ? <><X size={14} aria-hidden="true" /> {starting ? "Cancel" : "Stop"}</> : <><Users size={14} aria-hidden="true" /> Share</>}
      </button>
      <button ref={copy} className="ghost-button" type="button" disabled={!canCopy} title={hasInvite ? "Copy invite link" : "Copy table link"} onClick={onCopy}>
        <UserPlus size={14} aria-hidden="true" /> Copy
      </button>
    </div>}
    {quick && sharing && <p className="desktop-host-notice">{starting ? "Connecting to Cloudflare…" : "Cloudflare Quick Tunnel"}</p>}
    {connected && <p>{hasInvite ? "Copy includes your latest one-time invitation."
      : "Copy shares the table with returning players. For a new player, create an invite in Manage → People, then copy here."}</p>}
    {message && <p className="desktop-host-notice" role="status">{message}</p>}
    {connected && <p id={reminder}>Before stopping, ask remote players to export their notes in <strong>My notes → Files</strong>. {quick ? "This link expires when you stop." : "The same link works next time you share."}</p>}
    {(!quick || link) && <p className="desktop-host-url">{link || status?.webUrl || "Local server starting"}</p>}
    {!quick && onRetire && (confirming
      ? <div className="desktop-host-retire" role="group" aria-label="Replace the share link">
        <p>This stops sharing and permanently disables the current link. Players will need a new one, and notes saved under the old link stay in their browser.</p>
        <button className="danger-button" type="button" disabled={busy} onClick={() => { setConfirming(false); void onRetire(); }}>Disable old link</button>
        <button className="ghost-button" type="button" onClick={() => setConfirming(false)}>Keep link</button>
      </div>
      : <button className="ghost-button" type="button" disabled={busy} onClick={() => setConfirming(true)}>
        <Link2Off size={14} aria-hidden="true" /> Replace link
      </button>)}
    <div className="desktop-host-tools">
      <button className="icon-button" type="button" title="Open data folder" aria-label="Open data folder" onClick={onOpenFolder}>
        <Boxes size={15} aria-hidden="true" />
      </button>
      <button className="icon-button" type="button" title="Export logs" aria-label="Export logs" onClick={onExport}>
        <Download size={15} aria-hidden="true" />
      </button>
      <button className="icon-button" type="button" title="Refresh desktop status" aria-label="Refresh desktop status" onClick={onRefresh}>
        <RefreshCw size={15} aria-hidden="true" />
      </button>
    </div>
    {state !== "connected" && quick === (status?.relay.provider === "cloudflare") && status?.relay.lastError && <p role="alert">{status.relay.lastError}</p>}
  </section>;
}
