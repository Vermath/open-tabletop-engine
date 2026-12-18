import type { PermissionName, Visibility } from "@open-tabletop/core";
import { useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { DraftPersistenceNotice } from "./draft-persistence-notice.js";
import { inspectLocalDraft, removeLocalDraft } from "./local-draft-storage.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { useDeviceDraft } from "./use-device-draft.js";
import { loreCreateAttempt, validCreateRevision, type RecoverableCreate } from "./lore-create-attempt.js";

type LoreSubject = "Journal" | "Journal edit" | "Handout";
interface Audience {
  visibility: Visibility;
  visibleToUserIds: string[];
  visibleToActorIds: string[];
}

export function loreSeat(members: CampaignMemberInfo[], campaignId: string, userId: string, right: PermissionName) {
  return members.find((seat) => seat.active && seat.campaignId === campaignId && seat.userId === userId && seat.user.id === userId
    && seat.permissions.includes("campaign.read") && seat.permissions.includes(right));
}

interface LoreOptions<T extends Audience> {
  member?: CampaignMemberInfo;
  subject: LoreSubject;
  recordId?: string;
  legacyKey: string;
  initial: T;
  read(value: unknown): T | undefined;
  migrate?(value: T): T;
  busy: boolean;
}

function legacyDraft<T extends Audience>({ legacyKey, member, read }: LoreOptions<T>) {
  const old = inspectLocalDraft<unknown>(legacyKey);
  if (!member || old.status !== "ready") return;
  const stored = Date.parse(old.savedAt);
  // Earlier keys did not identify a membership. Never offer a draft predating
  // this seat or a role change.
  if (!(stored >= Date.parse(member.createdAt) && stored >= Date.parse(member.updatedAt))) return;
  const draft = read(old.value);
  if (!draft) return;
  return { draft, identity: JSON.stringify(old) };
}

/** Only drafts belonging to this exact active seat may reopen automatically. */
export function useLoreDraft<T extends Audience>(options: LoreOptions<T>) {
  const { subject, member, initial, recordId, read, legacyKey, busy } = options;
  const kind = subject === "Journal" ? "journal-create" : subject === "Journal edit" ? "journal-edit" : "handout";
  const canReadPrivate = member?.permissions.includes(subject === "Handout" ? "handout.readSecret" : "journal.readSecret");
  // A player can write a new entry for the GM without being allowed to read it
  // afterwards. Never open a privileged or legacy copy for such an author.
  const key = canReadPrivate ? localDraftKeyForSeat(kind, member, ...(recordId ? [recordId] : []))
    : subject === "Journal" && member?.role === "player" && member.updatedAt && member.permissions.includes("journal.create")
      ? localDraftKeyForSeat(kind, member, "author", member.updatedAt) : undefined;
  const [local, setLocal, device] = useDeviceDraft<RecoverableCreate<T> | undefined>(
    key, undefined, (value): value is RecoverableCreate<T> => !!read(value) && validCreateRevision(value));
  const creation = loreCreateAttempt<T>(local, initial, setLocal, subject === "Handout" && recordId === "new", busy);
  const [dismissed, setDismissed] = useState("");
  const prior = canReadPrivate && key && !local && device.status === "idle" && dismissed !== key ? legacyDraft(options) : undefined;
  function recover() {
    if (!prior || !key || busy || legacyDraft(options)?.identity !== prior.identity) return;
    const migrated = options.migrate?.(prior.draft) ?? prior.draft;
    const copy = { ...migrated, visibility: "gm_only" as const, visibleToUserIds: [], visibleToActorIds: [], pendingCampaignRevision: undefined };
    setLocal(copy);
    const saved = inspectLocalDraft<T>(key);
    if (saved.status === "ready" && JSON.stringify(saved.value) === JSON.stringify(copy)
      && legacyDraft(options)?.identity === prior.identity) removeLocalDraft(legacyKey);
  }

  const status = device.status === "restored" ? "saved" : local && !key ? "failed" : device.status;
  const notice = prior ? <details className="operator-section">
    <summary>Review an older device draft</summary>
    <p>This browser saved a draft for your account before drafts were tied to a seat. Recovery sets the audience to GM only. Review it before saving.</p>
    <div className="button-row wrap">
      <button type="button" className="ghost-button" disabled={busy} onClick={recover}>Recover for review</button>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => setDismissed(key!)}>Skip for now</button>
    </div>
  </details> : status === "conflict" ? device.notice
    : <DraftPersistenceNotice subject={subject} status={status} />;
  return {
    draft: local ?? initial,
    touched: !!local,
    showEditor: !!prior || !!local,
    creation,
    notice: <>{device.removalNotice ?? notice}{creation.notice}</>,
    update(edit: (current: T) => T) {
      if (busy || creation.pending) return;
      setLocal((current) => {
        const before = current ?? initial;
        const next = edit(before);
        // Switching audience requires an explicit selection, including on a restored draft.
        return next.visibility === before.visibility ? next : { ...next, visibleToUserIds: [], visibleToActorIds: [] };
      });
    },
    reset: () => device.reset(undefined),
    discard: () => device.discard(undefined),
  };
}
