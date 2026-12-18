import type { User } from "@open-tabletop/core";
import type { StateStore } from "./store.js";
import { publicUser, isDisabledUser } from "./user-profile.js";
import { countMapBy } from "./collection-counts.js";

/** Preserve first-match lookup for historical rows, even if an ID was repeated. */
export function indexSessionUsers(users: readonly User[]): Map<string, User> {
  const byId = new Map<string, User>();
  for (const user of users) {
    if (!byId.has(user.id)) byId.set(user.id, user);
  }
  return byId;
}

/** Account lists count active sessions. Auth diagnostics also include expired sessions. */
export function accountCounts(store: StateStore, activeAt?: number) {
  const sessions = activeAt === undefined
    ? store.state.sessions
    : store.state.sessions.filter((session) => Date.parse(session.expiresAt) > activeAt);
  const identities = countMapBy(store.state.identities, (identity) => identity.userId);
  const memberships = countMapBy(store.state.members, (member) => member.userId);
  const sessionCounts = countMapBy(sessions, (session) => session.userId);
  return (userId: string) => ({
    membershipCount: memberships.get(userId) ?? 0,
    identityCount: identities.get(userId) ?? 0,
    sessionCount: sessionCounts.get(userId) ?? 0
  });
}

export function adminUserSummary(store: StateStore) {
  const counts = accountCounts(store, Date.now());
  return (user: User) => ({ ...publicUser(user), disabled: isDisabledUser(user), ...counts(user.id) });
}
