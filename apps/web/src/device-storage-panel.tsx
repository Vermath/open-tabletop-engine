import { HardDrive, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { clearDeviceGroup, deviceCategories, readDeviceGroups, type DeviceGroup } from "./device-records.js";
import { usePaletteTarget } from "./palette-launch.js";
import { formatStorageBytes } from "./sheet-format.js";
import { inspectSiteStorage, requestSiteStorage, type SiteStorageState } from "./site-storage.js";
import "./device-storage.css";

interface Props {
  seat: CampaignMemberInfo;
  apiBase: string;
  campaignName: string;
}

function SiteStorageChoice() {
  const [policy, setPolicy] = useState<SiteStorageState | "pending">();
  useEffect(() => {
    let active = true;
    void inspectSiteStorage().then((state) => { if (active) setPolicy(state); });
    return () => { active = false; };
  }, []);

  function request() {
    if (policy !== "standard") return;
    setPolicy("pending");
    void requestSiteStorage().then(setPolicy);
  }

  if (!policy || policy === "unsupported") return null;
  return <section className="device-retention" aria-label="Site storage">
    <strong>Keep site data</strong>
    <p aria-live="polite">
      {policy === "protected" ? "This browser has granted persistent storage for this site."
        : policy === "declined" ? "The browser declined. Your current data is unchanged."
        : policy === "unavailable" ? "This browser could not confirm how long it will keep site data."
        : policy === "pending" ? "Waiting for the browser…"
        : "When space runs low, your browser may remove local data. Ask it to keep data for all tables on this site."}
    </p>
    {(policy === "standard" || policy === "pending") &&
      <button className="ghost-button" type="button" disabled={policy === "pending"} onClick={request}>Ask browser to keep data</button>}
    <small>Clearing browser data can still erase local work. Save a backup of important notes.</small>
  </section>;
}

export function DeviceStoragePanel({ seat, apiBase, campaignName }: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<DeviceGroup[]>();
  const [review, setReview] = useState<DeviceGroup>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  usePaletteTarget("device-storage", true, () => {
    if (!details.current) return;
    details.current.open = true;
    details.current.querySelector("summary")?.focus();
  });

  function refresh() {
    try {
      setGroups(readDeviceGroups(seat, apiBase));
      setError("");
    } catch {
      setGroups(undefined);
      setError("This browser blocked access to device storage.");
    }
  }

  useEffect(() => {
    if (!open) {
      setReview(undefined);
      setGroups(undefined);
      setNotice("");
      return;
    }
    refresh();
    // Keep the reviewed bytes fixed. Clearing checks them against current storage.
    if (review) return;
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [open, review, seat, apiBase]);

  function clear(group: DeviceGroup) {
    setNotice("");
    try {
      clearDeviceGroup(group);
      // Native storage notifications only reach other tabs. Update this tab's open tools too.
      for (const { key } of group.copies) {
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: null, storageArea: localStorage }));
      }
      setReview(undefined);
      refresh();
      setNotice(deviceCategories[group.category] + " cleared. Reload open tables before editing again.");
      details.current?.querySelector("summary")?.focus();
    } catch {
      refresh();
      setError("The saved data changed or the browser blocked removal. Cancel and review the current copy.");
    }
  }

  return <details id="device-storage" ref={details} className="account-box device-storage"
    onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><HardDrive size={17} aria-hidden="true" /> On this device</summary>
    <p>Personal data for your seat in <strong>{campaignName}</strong> stays in this browser. Anyone using this browser profile could read it.</p>
    {groups && <>
      <div className="device-row">
        <strong>{formatStorageBytes(groups.reduce((total, group) => total + group.size, 0))} on this device</strong>
        <button className="ghost-button" type="button" aria-label="Refresh device storage" disabled={!!review} onClick={refresh}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </div>
      {!groups.length && <p>No local entries for this seat yet.</p>}
      {groups.map((group) => {
        const label = deviceCategories[group.category];
        return <div className="device-row" key={group.category}>
          <span>{label}<small>{formatStorageBytes(group.size)}</small></span>
          <button type="button" className="ghost-button" disabled={!!review} aria-label={"Clear " + label}
            onClick={() => { setNotice(""); setError(""); setReview(group); }}>
            <Trash2 size={14} aria-hidden="true" /> Clear
          </button>
        </div>;
      })}
    </>}
    {open && groups && !review && <SiteStorageChoice />}
    {review && <div className="device-confirm" role="group" aria-label="Confirm local removal">
      <strong>Clear {deviceCategories[review.category]} from this device?</strong>
      <p>This cannot be undone. Shared records and downloaded files stay intact.</p>
      {review.category === "notebook" && <p>This includes unfinished writing. Save a backup in My notes first if you need one.</p>}
      <div className="device-row">
        <button className="ghost-button" autoFocus type="button" onClick={() => setReview(undefined)}>Cancel</button>
        <button className="primary-button" type="button" disabled={!!error} onClick={() => clear(review)}>Clear from device</button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <p>Shared maps, journal entries and table actions are saved by the host. Clearing a category here leaves the shared campaign intact.</p>
  </details>;
}
