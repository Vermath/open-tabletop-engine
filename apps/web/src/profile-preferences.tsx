import type { User, UserPreferences } from "@open-tabletop/core";
import { apiPatch, type Snapshot } from "./api.js";
import { defaultInterfaceSounds } from "./interface-sounds.js";

export const defaultUserPreferences: UserPreferences = {
  theme: "midnight",
  dice3dEnabled: true,
  reducedMotion: false,
  interfaceSounds: defaultInterfaceSounds,
  chatNotifications: "mentions"
};

export function resolvedUserPreferences(user: Pick<User, "preferences">): UserPreferences {
  return { ...defaultUserPreferences, ...user.preferences };
}

/** Only the fields actually edited in Account take precedence over newer
 * shortcuts. The mute button and volume slider are independent choices. */
export function mergePreferenceEdits(base: UserPreferences, edited: UserPreferences, current: UserPreferences): UserPreferences {
  const before = base.interfaceSounds ?? defaultInterfaceSounds;
  const after = edited.interfaceSounds ?? defaultInterfaceSounds;
  const sounds = current.interfaceSounds ?? defaultInterfaceSounds;
  return {
    theme: edited.theme === base.theme ? current.theme : edited.theme,
    dice3dEnabled: edited.dice3dEnabled === base.dice3dEnabled ? current.dice3dEnabled : edited.dice3dEnabled,
    reducedMotion: edited.reducedMotion === base.reducedMotion ? current.reducedMotion : edited.reducedMotion,
    chatNotifications: edited.chatNotifications === base.chatNotifications ? current.chatNotifications : edited.chatNotifications,
    interfaceSounds: {
      enabled: after.enabled === before.enabled ? sounds.enabled : after.enabled,
      volume: after.volume === before.volume ? sounds.volume : after.volume
    }
  };
}

export type ProfileUpdateInput = {
  user: User;
  displayName: string;
  preferences: UserPreferences;
  sync?: boolean;
  idempotencyKey: string;
};

export function mostRecentProfileUser(user: User, saved: User | undefined): User {
  return saved?.id === user.id && saved.updatedAt > user.updatedAt ? saved : user;
}

export function applyProfilePreferences(user: User, setTheme: (theme: UserPreferences["theme"]) => void, setDice3dEnabled: (enabled: boolean) => void): void {
  const preferences = resolvedUserPreferences(user);
  setTheme(preferences.theme);
  setDice3dEnabled(preferences.dice3dEnabled);
  document.documentElement.dataset.reducedMotion = preferences.reducedMotion ? "true" : "false";
  document.documentElement.dataset.chatNotifications = preferences.chatNotifications;
}

export function applyProfileUserToSnapshot(snapshot: Snapshot, user: User): Snapshot {
  if (snapshot.session?.user.id !== user.id) return snapshot;
  const updateMember = <T extends { user: Pick<User, "id" | "displayName" | "email"> }>(member: T): T =>
    member.user.id === user.id ? { ...member, user: { ...member.user, displayName: user.displayName, email: user.email } } : member;
  return {
    ...snapshot,
    session: { ...snapshot.session, user },
    members: snapshot.members.map(updateMember),
    organizationMembers: snapshot.organizationMembers.map(updateMember),
  };
}

export function updateUserProfile(input: ProfileUpdateInput): Promise<{ user: User }> {
  return apiPatch<{ user: User }>("/api/v1/auth/profile", {
    expectedUpdatedAt: input.user.updatedAt,
    displayName: input.displayName.trim(),
    ...(input.sync === false ? {} : { preferences: input.preferences })
  }, { idempotencyKey: input.idempotencyKey });
}
