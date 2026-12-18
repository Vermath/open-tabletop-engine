import { HardDrive, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import {
  clearDeviceGroup, deviceCategories, readDeviceGroups, reviewedDeviceGroup, type DeviceCategory, type DeviceGroup,
} from "./device-records.js";
import { usePaletteTarget } from "./palette-launch.js";
import { formatStorageBytes } from "./sheet-format.js";
import { inspectSiteStorage, requestSiteStorage, type SiteStorageState } from "./site-storage.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import "./device-storage.css";

interface Props {
  seat: CampaignMemberInfo;
  apiBase: string;
  campaignName: string;
}

const removalDetails: Record<DeviceCategory, string> = {
  notebook: "This includes unfinished writing and this notebook’s offline shortcut. Finish your draft first. My notes → Files → Save backup exports finished entries only.",
  drafts: "Save or copy unfinished work before you continue. This removes your local editor drafts.",
  settings: "Local choices such as map framing, dice tray settings and your place in the session will reset.",
  views: "Your named camera positions will be removed. The maps stay in the campaign.",
  shortcuts: "This removes your hotbar slots and pinned tools. Your character and its actions stay available.",
  macros: "To keep a copy, use Chat → Macros → Personal macro backups first. Shared campaign macros stay available.",
  audio: "This removes your local cues and listening preferences. Shared tracks stay available.",
};

function SiteStorageChoice() {
  const [policy, setPolicy] = useState<SiteStorageState | "pending">();
  const scope = useId();
  const answer = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusAfterRender();
  useEffect(() => {
    let active = true;
    void inspectSiteStorage().then((state) => { if (active) setPolicy(state); });
    return () => { active = false; };
  }, []);

  function request() {
    if (policy !== "standard") return;
    const trigger = document.activeElement;
    setPolicy("pending");
    void requestSiteStorage().then((state) => {
      setPolicy(state === "unsupported" ? "unavailable" : state);
      // The browser may take time to decide. Don't pull focus back from another task.
      if (document.activeElement === trigger || document.activeElement === document.body) focusNext(() => answer.current);
    });
  }

  if (!policy || policy === "unsupported") return null;
  return <section className="device-retention" aria-label="Site storage">
    <h3>Keep site data</h3>
    <p ref={answer} tabIndex={-1} aria-live="polite">
      {policy === "protected" ? "This browser has granted persistent storage for this site. Manage it in the browser’s site settings."
        : policy === "declined" ? "The browser declined. Your current data is unchanged."
        : policy === "unavailable" ? "This browser could not confirm how long it will keep site data."
        : policy === "pending" ? "Waiting for the browser…"
        : "When space runs low, your browser may remove local data. You can ask it to keep this site’s data."}
    </p>
    <small id={scope}>This covers all tables and accounts on this site in this browser profile. Clearing site data still erases local work. Keep a separate backup of important notes.</small>
    {(policy === "standard" || policy === "pending") &&
      <button className="ghost-button" type="button" disabled={policy === "pending"} aria-describedby={scope}
        onClick={request}>Ask browser to keep data</button>}
  </section>;
}

export function DeviceStoragePanel({ seat, apiBase, campaignName }: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const prompt = useId();
  const focusNext = useFocusAfterRender();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<DeviceGroup[]>();
  const [review, setReview] = useState<DeviceGroup>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  usePaletteTarget("device-storage", true, () => {
    if (!details.current) return;
    details.current.open = true;
    summary.current?.focus();
  });

  function refresh() {
    try {
      setGroups(readDeviceGroups(seat, apiBase));
      setError("");
    } catch {
      setGroups(undefined);
      setError("This browser blocked access to device storage. Check site permissions, then refresh.");
    }
  }

  useEffect(() => {
    if (!open) {
      setReview(undefined);
      setGroups(undefined);
      setNotice("");
      setError("");
      return;
    }
    // Keep the reviewed bytes fixed until the user cancels or confirms.
    if (review) return;
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [open, review, seat, apiBase]);

  function cancelReview() {
    setReview(undefined);
    refresh();
    focusNext(() => opener.current?.isConnected ? opener.current : summary.current);
  }

  function clear(group: DeviceGroup) {
    let removed = 0;
    try {
      const area = localStorage;
      const current = reviewedDeviceGroup(readDeviceGroups(seat, apiBase, area), group);
      clearDeviceGroup(current, area, (key) => {
        removed++;
        // Native events go to other tabs only. Notify this tab for each confirmed removal.
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: null, storageArea: area }));
      });
      setReview(undefined);
      refresh();
      setNotice(deviceCategories[group.category] + " cleared. Reload open tables before editing again.");
      focusNext(() => summary.current);
    } catch {
      setError(removed
        ? `Cleared ${removed} of ${group.copies.length} local records. Cancel to review what remains.`
        : "The saved data changed or the browser blocked removal. Cancel to review the current copy.");
      focusNext(() => cancel.current);
    }
  }

  return <details id="device-storage" ref={details} className="account-box device-storage"
    onToggle={(event) => setOpen(event.currentTarget.open)}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !event.currentTarget.open) return;
      event.preventDefault();
      event.stopPropagation();
      if (review) cancelReview();
      else {
        event.currentTarget.open = false;
        summary.current?.focus();
      }
    }}>
    <summary ref={summary}><HardDrive size={17} aria-hidden="true" /> On this device</summary>
    {notice && <p role="status">{notice}</p>}
    <p>These local copies are for your seat in <strong>{campaignName}</strong>. Anyone using this browser profile could read them.</p>
    <div className="device-row">
      <span><strong>Local copies</strong>
        {groups && <small>{formatStorageBytes(groups.reduce((total, group) => total + group.size, 0))} total</small>}
      </span>
      <button className="ghost-button" type="button" aria-label="Refresh device storage" disabled={!!review}
        onClick={() => { setNotice(""); refresh(); }}>
        <RefreshCw size={15} aria-hidden="true" /> Refresh
      </button>
    </div>
    {!review && error && <p role="alert">{error}</p>}
    {groups?.length === 0 && <p>No local entries for this seat yet.</p>}
    {groups?.map((group) => {
      const label = deviceCategories[group.category];
      const selected = review?.category === group.category ? review : undefined;
      return <div key={group.category}>
        <div className="device-row">
          <span>{label}<small>{formatStorageBytes(group.size)}</small></span>
          <button type="button" className="ghost-button" disabled={!!review} aria-label={"Clear " + label}
            aria-expanded={!!selected} onClick={(event) => {
              opener.current = event.currentTarget;
              setNotice("");
              setError("");
              setReview(group);
              focusNext(() => cancel.current);
            }}>
            <Trash2 size={14} aria-hidden="true" /> Clear
          </button>
        </div>
        {selected && <div className="device-confirm" role="group" aria-label="Confirm local removal">
          <div id={prompt}>
            <strong>Clear {label} for {campaignName} from this device?</strong>
            <p>{removalDetails[group.category]}</p>
            <p>This cannot be undone. Shared records and downloaded files stay intact.</p>
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="device-actions">
            <button className="ghost-button" ref={cancel} type="button" aria-describedby={prompt} onClick={cancelReview}>Cancel</button>
            <button className="ghost-button danger-button" type="button" disabled={!!error} onClick={() => clear(selected)}>Clear from device</button>
          </div>
        </div>}
      </div>;
    })}
    <p>Clearing a category leaves the shared campaign and your profile preferences intact. If you saved an offline sheet, remove that copy under Stats → Offline sheet.</p>
    {open && groups && !review && <SiteStorageChoice />}
  </details>;
}
