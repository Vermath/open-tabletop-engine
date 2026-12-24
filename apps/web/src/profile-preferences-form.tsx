import type { User, UserPreferences } from "@open-tabletop/core";
import { Check, RefreshCw, UserCog } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { browserUuid } from "./browser-uuid.js";
import { defaultInterfaceSounds } from "./interface-sounds.js";
import { mergePreferenceEdits, resolvedUserPreferences, type ProfileUpdateInput } from "./profile-preferences.js";
import { errorMessage } from "./sheet-format.js";

export function ProfilePreferences(props: { user: User; localDemo?: boolean; sync: boolean; onSave(input: ProfileUpdateInput): Promise<string> }) {
  const syncHint = useId();
  const [syncEdit, setSyncEdit] = useState<boolean>();
  const [nameEdit, setDisplayName] = useState<string>();
  const displayName = nameEdit ?? props.user.displayName;
  const [draft, setDraft] = useState<{ base: UserPreferences; edited: UserPreferences; startedWithSync: boolean }>();
  // Enabling sync elsewhere cannot volunteer unfinished local edits for upload.
  const defaultSync = props.sync && (draft?.startedWithSync ?? true);
  const sync = syncEdit ?? defaultSync;
  const base = resolvedUserPreferences(props.user);
  const preferences = draft ? mergePreferenceEdits(draft.base, draft.edited, base) : base;
  function setPreferences(update: (current: UserPreferences) => UserPreferences) {
    setDraft({ base, edited: update(preferences), startedWithSync: draft?.startedWithSync ?? props.sync });
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const attemptRef = useRef<{ fingerprint: string; idempotencyKey: string } | undefined>(undefined);

  useEffect(() => {
    setSyncEdit(undefined);
    setError("");
    // The server revision can arrive after the save resolves. Keep its
    // confirmation until the next edit or the form changes accounts.
    attemptRef.current = undefined;
  }, [props.user.id, props.sync]);

  async function save() {
    const fingerprint = JSON.stringify({ userUpdatedAt: props.user.updatedAt, displayName: displayName.trim(), preferences, sync });
    if (attemptRef.current?.fingerprint !== fingerprint) {
      attemptRef.current = { fingerprint, idempotencyKey: `profile-preferences:${props.user.id}:${browserUuid()}` };
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const saved = await props.onSave({ user: props.user, displayName, preferences, sync, idempotencyKey: attemptRef.current.idempotencyKey });
      attemptRef.current = undefined;
      setDraft(undefined);
      setSyncEdit(undefined);
      setDisplayName(undefined);
      setSuccess(saved);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const volume = preferences.interfaceSounds?.volume ?? defaultInterfaceSounds.volume;
  const volumeLabel = Math.round(volume * 100) + "%";
  return (
    <form className="account-box profile-preferences" onChange={() => setSuccess("")}
      onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="operator-heading">
        <div><div className="section-title">Profile &amp; preferences</div><h2>Personal play setup</h2></div>
        <UserCog size={17} aria-hidden="true" />
      </div>
      {props.localDemo && <p className="account-summary">These settings last until you leave the demo or refresh this tab.</p>}
      <label><span>Display name</span><input aria-label="Profile display name" autoComplete="name" value={displayName} disabled={busy} onChange={(event) => setDisplayName(event.target.value)} /></label>
      {!props.localDemo && <>
        <label className="inline-check">
          <input type="checkbox" aria-describedby={syncHint} checked={sync} disabled={busy}
            onChange={(event) => setSyncEdit(event.target.checked === defaultSync ? undefined : event.target.checked)} />
          Sync play preferences across devices
        </label>
        <p id={syncHint} className="account-summary">Your display name is shared with the table. {sync
          ? "Saving sends the settings below to your account. Devices with their own settings keep them."
          : "Saving keeps the settings below in this browser. Earlier account settings stay unchanged."}</p>
      </>}
      <label><span>Theme</span><select aria-label="Persisted interface theme" value={preferences.theme} disabled={busy} onChange={(event) => setPreferences((current) => ({ ...current, theme: event.target.value as UserPreferences["theme"] }))}><option value="midnight">Midnight</option><option value="ember">Ember</option></select></label>
      <label className="inline-check"><input type="checkbox" checked={preferences.dice3dEnabled} disabled={busy} onChange={(event) => setPreferences((current) => ({ ...current, dice3dEnabled: event.target.checked }))} /><span>Show 3D dice</span></label>
      <label className="inline-check"><input type="checkbox" checked={preferences.reducedMotion} disabled={busy} onChange={(event) => setPreferences((current) => ({ ...current, reducedMotion: event.target.checked }))} /><span>Reduce interface motion</span></label>
      <label className="inline-check"><input type="checkbox" checked={preferences.interfaceSounds?.enabled ?? true} disabled={busy} onChange={(event) => setPreferences((current) => ({ ...current, interfaceSounds: { ...(current.interfaceSounds ?? defaultInterfaceSounds), enabled: event.target.checked } }))} /><span>Play interface sounds</span></label>
      <label><span>Interface sound volume · {volumeLabel}</span>
        <input aria-label="Interface sound volume" aria-valuetext={volumeLabel} type="range" min={0} max={1} step={0.01} value={volume}
          disabled={busy || preferences.interfaceSounds?.enabled === false}
          onChange={(event) => setPreferences((current) => ({ ...current, interfaceSounds: { ...(current.interfaceSounds ?? defaultInterfaceSounds), volume: Number(event.target.value) } }))} />
      </label>
      <label><span>Chat notifications</span><select aria-label="Chat notification preference" value={preferences.chatNotifications} disabled={busy} onChange={(event) => setPreferences((current) => ({ ...current, chatNotifications: event.target.value as UserPreferences["chatNotifications"] }))}><option value="all">All new messages</option><option value="mentions">Mentions and whispers</option><option value="none">None</option></select></label>
      {error && <div className="inline-error" role="alert"><strong>Preferences were not saved.</strong><span>{error}</span><button className="ghost-button small" type="button" disabled={busy} onClick={() => void save()}><RefreshCw size={13} /> Retry</button></div>}
      {success && <p className="panel-success" role="status">{success}</p>}
      <button className="primary-button wide" type="submit" disabled={busy || !displayName.trim()}>{busy ? <RefreshCw className="spin" size={15} /> : <Check size={15} />} {busy ? "Saving..." : "Save profile & preferences"}</button>
    </form>
  );
}
