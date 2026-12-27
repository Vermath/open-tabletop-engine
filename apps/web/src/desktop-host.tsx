import { Boxes, Download, Globe, Link2Off, LockKeyhole, RadioTower, RefreshCw, UserPlus, Users, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "./i18n.js";
import type { DesktopPreloadApi, DesktopStatus } from "./desktop-api.js";
import "./desktop-host.css";

interface Props {
  desktop: DesktopPreloadApi;
  inviteToken: string;
  onStatus(message: string): void;
  onError(error: unknown): void;
}

/** The Electron bridge is present only on the host, never in remote players' browsers. */
export function DesktopHost({ desktop, inviteToken, onError, onStatus }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const report = useCallback((error: unknown) => {
    setNotice(t("Couldn’t complete that action. Refresh the desktop status and try again."));
    onError(error);
  }, [onError]);
  const controls = useDesktopHost({ desktop, inviteToken, onError: report, onStatus: message => {
    setNotice(message);
    onStatus(message);
  } });
  const state = controls.status?.relay.state;
  const sharing = state === "connected" || state === "starting" || state === "reconnecting";

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return <>
    <button type="button" className="desktop-host-launcher" aria-haspopup="dialog" aria-expanded={open}
      data-sharing={sharing} aria-label={t("Desktop host")} title={t("Desktop host") + " · " + stateLabel(state)}
      onClick={() => {
        setNotice("");
        dialog.current?.showModal();
        if (dialog.current) dialog.current.scrollTop = 0;
        setOpen(true);
      }}>
      <RadioTower size={18} aria-hidden="true" />
      <span>{t("Host##desktop")}</span>
    </button>
    {typeof document !== "undefined" && createPortal(
      <dialog className="desktop-host-sheet" ref={dialog} aria-label={t("Desktop hosting")}
        onClickCapture={event => { if ((event.target as Element).closest("button")) setNotice(""); }}
        onChange={() => setNotice("")} onClose={() => setOpen(false)}>
        <header>
          <h2>{t("Desktop host")}</h2>
          <button type="button" className="icon-button" aria-label={t("Close desktop host")} onClick={() => dialog.current?.close()}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <DesktopHostPanel {...controls} open={open} />
        <div className="desktop-host-feedback" role="status">{open && notice}</div>
      </dialog>, document.body)}
  </>;
}

function stateLabel(state?: DesktopStatus["relay"]["state"]) {
  switch (state) {
    case "stopped": return t("Stopped");
    case "starting": return t("Starting");
    case "connected": return t("Connected");
    case "reconnecting": return t("Reconnecting");
    case "error": return t("Error");
    default: return t("Checking…");
  }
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
      if (stop) onStatus(t("Internet sharing stopped"));
      else if (next.relay.state === "connected") onStatus(t("Internet sharing started"));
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
      if (next.cloudflare?.state === "ready") onStatus(t("Cloudflare is ready. Choose Share when you want to go online."));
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
      onStatus(!link ? t("Start sharing before copying an invite link")
        : !inviteToken ? t("Table link copied for returning players") : t("Invite link copied"));
    } catch (error) {
      onError(error);
    }
  }

  async function retire() {
    if (!desktop.retireShareAddress) return;
    setBusy(true);
    try {
      update(await desktop.retireShareAddress());
      onStatus(t("The old link no longer works. Share to create a new one."));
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
    onExport: () => desktop.exportLogs().then(path => onStatus(t("Logs exported to {0}", path))).catch(onError),
    onRefresh: () => desktop.getDesktopStatus().then(update).catch(onError),
  };
}

type OptionalControls = "onRetire" | "onInstall" | "hasInvite";
type PanelProps = { open?: boolean } & Omit<ReturnType<typeof useDesktopHost>, OptionalControls> & Partial<Pick<ReturnType<typeof useDesktopHost>, OptionalControls>>;

/** A plain description of whether players can reach the table right now. */
function shareMessage(state: string, addressChanged?: boolean) {
  if (state === "reconnecting") return t("The connection dropped. Reconnecting with the same link. Players can keep the table open.");
  if (state === "connected" && addressChanged) return t("The previous link is no longer available. Send players this new link.");
  return "";
}

export function DesktopHostPanel({ open = true, status, busy, onShare, onRetire, onInstall, hasInvite, onCopy, onOpenFolder, onExport, onRefresh }: PanelProps) {
  const state = status?.relay.state ?? "stopped";
  const connected = state === "connected";
  const sharing = connected || state === "starting" || state === "reconnecting";
  const [method, setMethod] = useState<string>();
  const quick = (sharing ? status?.relay.provider : method ?? status?.relay.provider) === "cloudflare";
  const setup = quick && !sharing ? status?.cloudflare : undefined;
  const needsInstall = setup && setup.state !== "ready";
  const starting = quick && state === "starting";
  const message = shareMessage(state, status?.relay.addressChanged);
  const link = connected || state === "reconnecting" ? status?.relay.publicUrl : undefined;
  const canCopy = link && (connected || (!quick && state === "reconnecting"));
  const [confirming, setConfirming] = useState(false);
  // Consent applies to the address the user saw. A public URL replacing
  // a local one (and vice versa) must never inherit the previous reveal.
  const address = link || (!quick ? status?.webUrl : undefined);
  const [revealedAddress, setRevealedAddress] = useState<string>();
  const revealed = open && !!address && address === revealedAddress;
  useLayoutEffect(() => {
    setRevealedAddress(undefined);
    setConfirming(false);
  }, [open, address, quick]);
  const reminder = useId();
  const progress = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);

  // Keep keyboard focus on the next action while the connector starts or installs.
  useLayoutEffect(() => {
    if (!busy && document.activeElement === progress.current) {
      (connected && link ? copy.current : toggle.current)?.focus();
    }
  }, [busy, connected, link]);

  return <section className="desktop-host-panel" aria-label={t("Desktop host")}>
    <div className="desktop-host-heading" data-state={state}>
      {sharing ? <Globe size={22} aria-hidden="true" /> : <LockKeyhole size={22} aria-hidden="true" />}
      <div>
        <span ref={progress} role="status" tabIndex={-1}>{stateLabel(status?.relay.state)}</span>
        <p>{connected ? t("Your sign-in page is public. Players still need access to join.")
          : sharing ? t("Your sign-in page will be public while sharing.")
          : status && t("Share makes your sign-in page public until you stop.")}</p>
      </div>
    </div>
    {status?.cloudflare && onInstall && !sharing
      ? <label className="desktop-host-method">{t("Share via")}
        <select value={quick ? "cloudflare" : "relay"} disabled={busy} onChange={event => setMethod(event.target.value)}>
          <option value="relay">{t("OpenTabletop relay")}</option>
          <option value="cloudflare">Cloudflare Tunnel</option>
        </select>
      </label>
      : status && <strong className="desktop-host-method">
        {quick ? starting ? t("Connecting to Cloudflare…") : "Cloudflare Quick Tunnel" : t("OpenTabletop relay")}
      </strong>}
    {setup && <div className="desktop-cloudflare">
      <p><strong>Quick Tunnel</strong> · {t("No account or router setup. Each session gets a new link.")}</p>
      {needsInstall && setup.state !== "unavailable" && <>
        <p>{t("Get cloudflared {0} from GitHub{1}. Installing won’t start sharing.", setup.version ?? "",
          setup.downloadBytes ? " (" + Math.ceil(setup.downloadBytes / 1e6) + " MB)" : "")}</p>
        <button type="button" ref={toggle} disabled={busy || setup.state === "installing"} className="primary-button"
          onClick={event => {
            if (event.detail === 0) progress.current?.focus();
            void onInstall?.();
          }}>
          {setup.state === "installing" ? t("Installing…") : setup.problem ? t("Retry install") : t("Install cloudflared")}
        </button>
        {setup.state === "installing" && <progress max={setup.downloadBytes} value={setup.receivedBytes} aria-label={t("Downloading cloudflared")} />}
      </>}
      {setup.problem && <p role="alert">{setup.problem}</p>}
      <p><a href="https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/"
        target="_blank" rel="noopener noreferrer">{t("Quick Tunnel limits")}</a> · <a href="https://www.cloudflare.com/website-terms/" target="_blank" rel="noopener noreferrer">{t("Terms")}</a></p>
    </div>}
    {status && !quick && !sharing && <p>{t("Keep the same address between sessions. Only share it with your players.")}</p>}
    {state !== "connected" && quick === (status?.relay.provider === "cloudflare") && status?.relay.lastError && <p role="alert">{status.relay.lastError}</p>}
    {!needsInstall && <div className="desktop-host-actions">
      <button ref={toggle} className={sharing ? "danger-button" : "primary-button"} type="button" disabled={!status || (busy && !starting)}
        aria-describedby={connected ? reminder : undefined} title={sharing ? t("Stop internet sharing") : t("Share this table online")}
        onClick={event => {
          if (event.detail === 0) progress.current?.focus();
          void onShare(sharing, quick);
        }}>
        {sharing ? <><X size={16} aria-hidden="true" /> {starting ? t("Cancel") : t("Stop")}</> : <><Users size={16} aria-hidden="true" /> {t("Share")}</>}
      </button>
      <button ref={copy} className={canCopy ? "primary-button" : "ghost-button"} type="button" disabled={!canCopy} title={hasInvite ? t("Copy invite link") : t("Copy table link")} onClick={onCopy}>
        <UserPlus size={16} aria-hidden="true" /> {t("Copy")}
      </button>
    </div>}
    {connected && <p>{hasInvite ? t("Copy includes your latest one-time invitation.")
      : t("Copy shares the table with returning players. For a new player, create an invite in Manage → People, then copy here.")}</p>}
    {message && <p className="desktop-host-notice" role="status">{message}</p>}
    {connected && <p id={reminder}>{t("Before stopping, ask remote players to export their notes in")} <strong>{t("My notes → Files")}</strong>. {quick ? t("This link expires when you stop.") : t("The same link works next time you share.")}</p>}
    {address && <div className="desktop-host-address">
      <button className="ghost-button" type="button" aria-expanded={revealed} onClick={() => setRevealedAddress(revealed ? undefined : address)}>
        {revealed ? t("Hide address") : link ? t("Show table address") : t("Show local address")}
      </button>
      {revealed && <p className="desktop-host-url">{address}</p>}
    </div>}
    {!quick && onRetire && (confirming
      ? <div className="desktop-host-retire" role="group" aria-label={t("Replace the share link")}>
        <p>{t("This stops sharing and permanently disables the current link. Players will need a new one, and notes saved under the old link stay in their browser.")}</p>
        <button className="danger-button" type="button" disabled={busy} onClick={() => { setConfirming(false); void onRetire(); }}>{t("Disable old link")}</button>
        <button className="ghost-button" type="button" onClick={() => setConfirming(false)}>{t("Keep link")}</button>
      </div>
      : <button className="desktop-host-replace ghost-button" type="button" disabled={busy || !status} onClick={() => setConfirming(true)}>
        <Link2Off size={15} aria-hidden="true" /> {t("Replace link")}
      </button>)}
    <div className="desktop-host-tools">
      <button className="ghost-button" type="button" aria-label={t("Open data folder")} onClick={onOpenFolder}>
        <Boxes size={16} aria-hidden="true" /> {t("Data folder")}
      </button>
      <button className="ghost-button" type="button" aria-label={t("Export logs")} onClick={onExport}>
        <Download size={16} aria-hidden="true" /> {t("Export logs")}
      </button>
      <button className="ghost-button" type="button" aria-label={t("Refresh desktop status")} onClick={onRefresh}>
        <RefreshCw size={16} aria-hidden="true" /> {t("Refresh")}
      </button>
    </div>
  </section>;
}
