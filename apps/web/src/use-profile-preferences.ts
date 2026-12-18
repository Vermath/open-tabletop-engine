import type { User } from "@open-tabletop/core";
import { useEffect, useRef, useState, type RefObject } from "react";
import { dice3dStorageKey, initialDice3dEnabled } from "./dice-3d.js";
import { initialUiTheme, nextUiTheme, uiThemeLabel, uiThemeStorageKey, type UiTheme } from "./ui-theme.js";
import { applyProfilePreferences, applyProfileUserToSnapshot, mostRecentProfileUser, resolvedUserPreferences, updateUserProfile, type ProfileUpdateInput } from "./profile-preferences.js";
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
  const profilePreferenceQueueRef = useRef(new KeyedMutationQueue());
  const savedProfileRef = useRef<User | undefined>(undefined);
  const {
    settings: interfaceSounds, toggle: toggleInterfaceSounds, play: playInterfaceCue,
    applySavedSettings: applySavedInterfaceSounds, readToggleVersion: readSoundToggleVersion
  } = useInterfaceSounds({
    ...sounds,
    preferences: signedInUser?.preferences?.interfaceSounds,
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
    if (signedInUser) applyPreferenceRuntime(signedInUser);
  }, [signedInUser?.id, signedInUser?.updatedAt]);

  function applyPreferenceRuntime(user: User): void {
    applyProfilePreferences(user, setUiTheme, setDice3dEnabled);
  }

  function applyAuthenticatedUser(user: User, soundToggleVersion?: number): void {
    if (user.id !== realtimeSelectionRef.current.userId) return;
    if (mostRecentProfileUser(user, savedProfileRef.current) !== user) return;
    savedProfileRef.current = user;
    if (soundToggleVersion !== undefined) applySavedInterfaceSounds(user.id, user.preferences?.interfaceSounds, soundToggleVersion);
    applyPreferenceRuntime(user);
    setSnapshot((current) => applyProfileUserToSnapshot(current, user));
    setStatus(localDemo ? "Preferences updated in this tab" : "Profile preferences synced");
  }

  async function writePreferences(input: ProfileUpdateInput) {
    if (!localDemo) return updateUserProfile(input);
    const timestamp = Math.max(Date.now(), Date.parse(input.user.updatedAt) + 1);
    return { user: { ...input.user, displayName: input.displayName.trim(), preferences: input.preferences, updatedAt: new Date(timestamp).toISOString() } };
  }

  function saveProfilePreferences(input: ProfileUpdateInput): Promise<void> {
    const soundToggleVersion = readSoundToggleVersion();
    return profilePreferenceQueueRef.current.enqueue(input.user.id, async () => {
      if (input.user.id !== realtimeSelectionRef.current.userId) throw new Error("The signed-in account changed before the profile could be saved.");
      const user = mostRecentProfileUser(input.user, savedProfileRef.current);
      const result = await writePreferences({ ...input, user, idempotencyKey: `${input.idempotencyKey}:${user.updatedAt}` });
      applyAuthenticatedUser(result.user, soundToggleVersion);
    });
  }

  function persistQuickPreferences(patch: Partial<NonNullable<User["preferences"]>>, label: string, save?: InterfaceSoundSave): void {
    const signedIn = snapshotRef.current.session?.user;
    if (!signedIn) return;
    const { id } = signedIn;
    const attemptKey = `profile-quick-preference:${id}:${globalThis.crypto.randomUUID()}`;
    if (!save) applyPreferenceRuntime({ ...signedIn, preferences: { ...resolvedUserPreferences(signedIn), ...patch } });
    void runAction(label, () => profilePreferenceQueueRef.current.enqueue(id, async () => {
      const active = snapshotRef.current.session?.user;
      if (active?.id !== id || realtimeSelectionRef.current.userId !== id || (save && !save.isCurrent())) return;
      const user = mostRecentProfileUser(active, savedProfileRef.current);
      const previous = resolvedUserPreferences(user);
      const preferences = { ...previous, ...patch };
      if (save && patch.interfaceSounds) {
        preferences.interfaceSounds = { ...(previous.interfaceSounds ?? patch.interfaceSounds), enabled: patch.interfaceSounds.enabled };
      }
      try {
        const result = await writePreferences({ user, displayName: user.displayName, preferences, idempotencyKey: `${attemptKey}:${user.updatedAt}` });
        applyAuthenticatedUser(result.user);
        save?.onSaved();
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
    interfaceSounds, toggleInterfaceSounds, playInterfaceCue, saveProfilePreferences
  };
}
