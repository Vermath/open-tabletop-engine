import { browserUuid } from "./browser-uuid.js";
import type { User } from "@open-tabletop/core";
import { useEffect, useRef, useState, type RefObject } from "react";
import { dice3dStorageKey, initialDice3dEnabled } from "./dice-3d.js";
import { initialUiTheme, nextUiTheme, uiThemeLabel, uiThemeStorageKey, type UiTheme } from "./ui-theme.js";
import { applyProfilePreferences, applyProfileUserToSnapshot, mergePreferenceEdits, mostRecentProfileUser, resolvedUserPreferences, updateUserProfile, type ProfileUpdateInput } from "./profile-preferences.js";
import { usePlayPreferences } from "./play-preferences.js";
import { KeyedMutationQueue } from "./keyed-mutation-queue.js";
import { useInterfaceSounds, type InterfaceSoundSave } from "./interface-sounds.js";
import { dice3dPreferenceEnvironment } from "./startup-state.js";
import type { SnapshotUpdates, WorkspaceSelection } from "./use-workspace-requests.js";

interface ProfileOptions extends SnapshotUpdates {
  signedInUser?: User;
  localDemo?: boolean;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  sounds: Omit<Parameters<typeof useInterfaceSounds>[0], "preferences" | "onSettingsChange">;
  runAction(label: string, action: () => Promise<void>): Promise<void>;
  setStatus(message: string): void;
}

function rememberPreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A blocked storage area must not prevent changing preferences for this session.
  }
}

/** Menu shortcuts and the full profile form share the same per-account write queue and revision. */
export function useProfilePreferences({
  signedInUser, localDemo, snapshotRef, setSnapshot, realtimeSelectionRef, runAction, setStatus, sounds
}: ProfileOptions) {
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => initialUiTheme((key) => window.localStorage.getItem(key)));
  const [dice3dEnabled, setDice3dEnabled] = useState(() => initialDice3dEnabled((key) => window.localStorage.getItem(key), dice3dPreferenceEnvironment()));
  const device = usePlayPreferences(localDemo ? undefined : signedInUser);
  const profileUser = signedInUser && device.apply(signedInUser);
  const playPreferences = resolvedUserPreferences(profileUser ?? {});
  const profilePreferenceQueueRef = useRef(new KeyedMutationQueue());
  const savedProfileRef = useRef<User | undefined>(undefined);
  const {
    settings: interfaceSounds, toggle: toggleInterfaceSounds, play: playInterfaceCue,
    applySavedSettings: applySavedInterfaceSounds, readToggleVersion: readSoundToggleVersion
  } = useInterfaceSounds({
    ...sounds,
    preferences: playPreferences.interfaceSounds,
    onSettingsChange: (settings, save) => persistQuickPreferences({ interfaceSounds: settings }, "Set interface sounds", save)
  });

  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme;
    if (!localDemo) rememberPreference(uiThemeStorageKey, uiTheme);
  }, [uiTheme, localDemo]);

  useEffect(() => {
    if (!localDemo) rememberPreference(dice3dStorageKey, dice3dEnabled ? "on" : "off");
  }, [dice3dEnabled, localDemo]);

  useEffect(() => {
    if (profileUser) applyPreferenceRuntime(profileUser);
  }, [profileUser?.id, profileUser?.updatedAt, playPreferences.theme, playPreferences.dice3dEnabled,
    playPreferences.reducedMotion, playPreferences.chatNotifications]);

  function applyPreferenceRuntime(user: User): void {
    applyProfilePreferences(user, setUiTheme, setDice3dEnabled);
  }

  async function savePreferences(input: ProfileUpdateInput, choice: ReturnType<typeof device.current>, soundToggleVersion?: number): Promise<string> {
    const { user, preferences } = input;
    const sync = !localDemo && (input.sync ?? choice?.sync ?? false);
    const displayName = input.displayName.trim();
    let account = user;
    if (localDemo) {
      const timestamp = Math.max(Date.now(), Date.parse(user.updatedAt) + 1);
      account = { ...user, displayName, preferences, updatedAt: new Date(timestamp).toISOString() };
    } else if (sync || displayName !== user.displayName) {
      // With sync off only the public name goes over the wire. Keep the server revision separate.
      account = (await updateUserProfile({ ...input, displayName, sync,
        idempotencyKey: `${input.idempotencyKey}:${user.updatedAt}` })).user;
    }
    if (account.id !== realtimeSelectionRef.current.userId || mostRecentProfileUser(account, savedProfileRef.current) !== account) return "";
    if (account !== user) {
      savedProfileRef.current = account;
      setSnapshot((current) => applyProfileUserToSnapshot(current, account));
    }
    // A completed request can update the server revision, but it cannot undo
    // a newer opt-out or replace the other tab's local settings.
    const changed = device.current() !== choice;
    const stored = !localDemo && !changed && device.set(sync ? { sync: true } : { sync: false, preferences });
    const effective = device.apply(account);
    if (soundToggleVersion !== undefined) applySavedInterfaceSounds(account.id, effective.preferences?.interfaceSounds, soundToggleVersion);
    applyPreferenceRuntime(effective);
    const status = changed ? "Kept the newer play preferences from another tab."
      : localDemo ? "Preferences updated in this tab"
      : sync ? stored ? "Profile preferences synced" : "Profile preferences synced. Enable sync again next visit."
      : stored ? "Preferences saved on this device" : "Preferences applied in this tab. Browser storage is unavailable.";
    return status;
  }

  function saveProfilePreferences(input: ProfileUpdateInput) {
    const soundToggleVersion = readSoundToggleVersion();
    return profilePreferenceQueueRef.current.enqueue(input.user.id, async () => {
      if (input.user.id !== realtimeSelectionRef.current.userId) throw new Error("The signed-in account changed before the profile could be saved.");
      const account = snapshotRef.current.session?.user;
      if (account?.id !== input.user.id) throw new Error("The signed-in account changed before the profile could be saved.");
      const choice = device.current();
      if (device.changedElsewhere()) throw new Error("Play preferences changed in another tab. Review the settings before saving again.");
      const user = mostRecentProfileUser(account, savedProfileRef.current);
      const preferences = mergePreferenceEdits(resolvedUserPreferences(input.user), input.preferences, resolvedUserPreferences(device.apply(user)));
      return savePreferences({ ...input, user, preferences }, choice, soundToggleVersion);
    });
  }

  function persistQuickPreferences(patch: Partial<NonNullable<User["preferences"]>>, label: string, save?: InterfaceSoundSave): void {
    const signedIn = snapshotRef.current.session?.user;
    if (!signedIn) return;
    const { id } = signedIn;
    const attemptKey = `profile-quick-preference:${id}:${browserUuid()}`;
    if (!save) applyPreferenceRuntime({ ...signedIn, preferences: { ...playPreferences, ...patch } });
    void runAction(label, () => profilePreferenceQueueRef.current.enqueue(id, async () => {
      const active = snapshotRef.current.session?.user;
      if (active?.id !== id || realtimeSelectionRef.current.userId !== id || (save && !save.isCurrent())) return;
      const user = mostRecentProfileUser(active, savedProfileRef.current);
      const choice = device.current();
      const previous = resolvedUserPreferences(device.apply(user));
      const preferences = { ...previous, ...patch };
      if (save && patch.interfaceSounds) {
        preferences.interfaceSounds = { ...(previous.interfaceSounds ?? patch.interfaceSounds), enabled: patch.interfaceSounds.enabled };
      }
      try {
        const status = await savePreferences({ user, displayName: user.displayName, preferences, idempotencyKey: attemptKey }, choice);
        // The account form announces its own result. Only shortcuts use the rail.
        if (status) {
          setStatus(status);
          save?.onSaved();
        }
      } catch (failure) {
        if (!save && realtimeSelectionRef.current.userId === id) applyPreferenceRuntime({ ...user, preferences: previous });
        throw failure;
      }
    }));
  }

  const nextTheme = nextUiTheme(uiTheme);
  const nextThemeLabel = uiThemeLabel(nextTheme);
  const themeTitle = `Theme: ${uiThemeLabel(uiTheme)} - switch to ${nextThemeLabel}`;
  const themeActionLabel = `Switch theme to ${nextThemeLabel}`;
  const dice3dActionLabel = dice3dEnabled ? "Use text-only dice" : "Enable 3D dice";

  function toggleTheme() {
    persistQuickPreferences({ theme: nextTheme }, themeActionLabel);
  }

  function toggleDice3d() {
    persistQuickPreferences({ dice3dEnabled: !dice3dEnabled }, dice3dActionLabel);
  }

  return {
    uiTheme, themeTitle, themeActionLabel, toggleTheme, dice3dEnabled, dice3dActionLabel, toggleDice3d,
    interfaceSounds, toggleInterfaceSounds, playInterfaceCue, saveProfilePreferences, profileUser, playPreferences, syncPreferences: device.sync
  };
}
