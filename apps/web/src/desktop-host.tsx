import { Boxes, Download, RefreshCw, UserPlus, Users, X } from "lucide-react";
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

  async function share(stop: boolean) {
    setBusy(true);
    try {
      update(stop ? await desktop.stopInternetShare() : await desktop.startInternetShare({ inviteToken }));
      onStatus(stop ? "Internet sharing stopped" : "Internet sharing started");
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  return {
    status, busy, onShare: share,
    onCopy: () => desktop.copyInviteLink().then(link => onStatus(link ? "Invite link copied" : "Start sharing before copying an invite link")).catch(onError),
    onOpenFolder: () => desktop.openDataFolder().catch(onError),
    onExport: () => desktop.exportLogs().then(path => onStatus(`Logs exported to ${path}`)).catch(onError),
    onRefresh: () => desktop.getDesktopStatus().then(update).catch(onError),
  };
}

type PanelProps = ReturnType<typeof useDesktopHost>;

export function DesktopHostPanel({ status, busy, onShare, onCopy, onOpenFolder, onExport, onRefresh }: PanelProps) {
  const state = status?.relay.state ?? "stopped";
  const connected = state === "connected";
  const sharing = connected || state === "starting";
  const link = status?.relay.inviteUrl ?? status?.relay.publicUrl;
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
    <div className="desktop-host-actions">
      <button ref={toggle} className={sharing ? "ghost-button" : "primary-button"} type="button" disabled={busy}
        aria-describedby={connected ? reminder : undefined} title={sharing ? "Stop internet sharing" : "Share this table online"}
        onClick={event => {
          if (event.detail === 0) progress.current?.focus();
          void onShare(sharing);
        }}>
        {sharing ? <><X size={14} aria-hidden="true" /> Stop</> : <><Users size={14} aria-hidden="true" /> Share</>}
      </button>
      <button ref={copy} className="ghost-button" type="button" disabled={!link} title="Copy invite link" onClick={onCopy}>
        <UserPlus size={14} aria-hidden="true" /> Copy
      </button>
    </div>
    {connected && <p id={reminder}>Before stopping, ask remote players to export their notes in <strong>My notes → Files</strong>.</p>}
    <p className="desktop-host-url">{link || status?.webUrl || "Local server starting"}</p>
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
    {status?.relay.lastError && <p role="alert">{status.relay.lastError}</p>}
  </section>;
}
