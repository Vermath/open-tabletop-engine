import { searchKey } from "./player-text.js";
import { WorkspaceLinkButton } from "./workspace-link.js";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { handoutAudience, handoutPresentationImages, mergeHandoutReadReceipt, upsertHandoutItem, type HandoutLibraryItem, type HandoutLibraryUpdate } from "./handout-library-state.js";
export { mergeHandoutReadReceipt, upsertHandoutItem, type HandoutLibraryItem, type HandoutLibraryUpdate } from "./handout-library-state.js";
import { HandoutAssetGallery } from "./handout-asset-gallery.js";
export { HandoutAssetGallery } from "./handout-asset-gallery.js";
import { PresentToPlayers } from "./presentation.js";
import { writePinDrag } from "./scene-pin-drag.js";
import { EmptyState } from "./workspace-states.js";
import type { PageClipResult } from "@open-tabletop/api-contracts";
import type { Actor, MapAsset, Visibility } from "@open-tabletop/core";
import { BookOpen, Check, Eye, FileText, Link2, Plus, Save, Scissors, Search, Trash2, Users } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiDelete, apiPatch, apiPost, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { campaignSearchAnchorId } from "./campaign-search-navigation.js";
import { localDraftKey } from "./local-draft-storage.js";
import { loreSeat, useLoreDraft } from "./lore-device-draft.js";
import { MarkdownDocument } from "./markdown-document.js";
import { formatNumber } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { loreMutationFeedback } from "./lore-mutation-feedback.js";
import type { LoreCreateAttempt } from "./lore-create-attempt.js";
import type { LoreCollectionLoadState, WorldAtlasWorld } from "./world-atlas-panel.js";

const PageClipDialog = lazy(() => import("./page-clip-dialog.js"));

export type HandoutReadFilter = "all" | "unread" | "read";

export interface HandoutDraft {
  id?: string;
  expectedUpdatedAt?: string;
  worldId: string;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: string[];
  visibleToActorIds: string[];
  assetIds: string[];
  tags: string;
}

export function parseHandoutTags(value: string): string[] {
  return [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))];
}

export function filterHandoutLibrary(items: HandoutLibraryItem[], input: { query: string; worldId: string; read: HandoutReadFilter; userId: string }): HandoutLibraryItem[] {
  const query = searchKey(input.query.trim());
  return items
    .filter((item) => !input.worldId || (input.worldId === "unfiled" ? !item.worldId : item.worldId === input.worldId))
    .filter((item) => input.read === "all" || (input.read === "read") === item.readByUserIds.includes(input.userId))
    .filter((item) => !query || [item.title, item.body, ...item.tags].some((value) => searchKey(value).includes(query)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function markHandoutRead(handoutId: string, expectedUpdatedAt: string): Promise<HandoutLibraryItem> {
  return apiPost<HandoutLibraryItem>(`/api/v1/handouts/${encodeURIComponent(handoutId)}/read`, { expectedUpdatedAt });
}

export function persistHandout(campaignId: string, campaignUpdatedAt: string, input: HandoutDraft, onReplay?: () => void): Promise<HandoutLibraryItem> {
  const expectedUpdatedAt = input.id ? input.expectedUpdatedAt : campaignUpdatedAt;
  if (!expectedUpdatedAt) return Promise.reject(new Error("The handout revision is unavailable. Refresh and try again."));
  const payload = { ...handoutPayload(input), expectedUpdatedAt };
  return input.id
    ? apiPatch<HandoutLibraryItem>(`/api/v1/handouts/${input.id}`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey(`handout:update:${input.id}`, expectedUpdatedAt, payload)
    })
    : apiPost<HandoutLibraryItem>(`/api/v1/campaigns/${campaignId}/handouts`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey(`handout:create:${campaignId}`, expectedUpdatedAt, payload), onReplay
    });
}

export function deleteLibraryHandout(handoutId: string, expectedUpdatedAt: string): Promise<unknown> {
  return apiDelete<unknown>(`/api/v1/handouts/${handoutId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, {
    idempotencyKey: sharedMutationIdempotencyKey(`handout:delete:${handoutId}`, expectedUpdatedAt, {})
  });
}

function toggleId(values: string[], id: string, checked: boolean): string[] {
  return checked ? [...new Set([...values, id])] : values.filter((value) => value !== id);
}

function visibilityLabel(visibility: Visibility): string {
  if (visibility === "gm_only") return "GM only";
  if (visibility === "specific_players") return "Selected players";
  if (visibility === "specific_characters") return "Character owners";
  return "Everyone";
}

export function storedHandoutDraft(value: unknown): HandoutDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const draft = value as Partial<HandoutDraft>;
  if (draft.id !== undefined && typeof draft.id !== "string") return undefined;
  if (draft.expectedUpdatedAt !== undefined && typeof draft.expectedUpdatedAt !== "string") return undefined;
  if (typeof draft.worldId !== "string" || typeof draft.title !== "string" || typeof draft.body !== "string" || typeof draft.tags !== "string") return undefined;
  if (typeof draft.visibility !== "string" || !["public", "gm_only", "specific_players", "specific_characters"].includes(draft.visibility)) return undefined;
  if (!Array.isArray(draft.visibleToUserIds) || !draft.visibleToUserIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.visibleToActorIds) || !draft.visibleToActorIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.assetIds) || !draft.assetIds.every((id) => typeof id === "string")) return undefined;
  return draft as HandoutDraft;
}

export function HandoutLibraryPanel(props: {
  campaignId: string;
  campaignUpdatedAt: string;
  currentUserId: string;
  handouts: HandoutLibraryItem[];
  selectedHandoutId?: string;
  onSelectHandout?(id: string): void;
  worlds: WorldAtlasWorld[];
  members: Snapshot["members"];
  actors: Actor[];
  assets: MapAsset[];
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canPresent?: boolean;
  pageClipAccess?: { handout: boolean; scene: boolean };
  loadState?: LoreCollectionLoadState;
  loadError?: string;
  onRetryLoad?(): void;
  onHandoutsChange(update: HandoutLibraryUpdate): void;
  onRefreshSharedState(): Promise<void>;
  onStatus(message: string): void;
}) {
  const [query, setQuery] = useState("");
  const [worldFilter, setWorldFilter] = useState("");
  const [readFilter, setReadFilter] = useState<HandoutReadFilter>("all");
  const [localId, setLocalId] = useState("");
  const selectedId = props.selectedHandoutId ?? localId;
  const setSelectedId = props.onSelectHandout ?? setLocalId;
  const [opening, setOpening] = useState("");
  const [creating, setCreating] = useState(false);
  const [clipping, setClipping] = useState(false);
  const [busy, setBusy] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const selected = props.handouts.find((item) => item.id === selectedId);
  const deletion = useDeleteConfirmation(props.canDelete ? selected : undefined);
  const filtered = useMemo(() => filterHandoutLibrary(props.handouts, { query, worldId: worldFilter, read: readFilter, userId: props.currentUserId }), [props.handouts, props.currentUserId, query, readFilter, worldFilter]);

  useEffect(() => {
    if (!selectedId || props.handouts.some((item) => item.id === selectedId)) return;
    setSelectedId("");
  }, [props.handouts, selectedId]);

  useEffect(() => {
    if (selectedId) setCreating(false);
    if (!creating && !selectedId) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.scrollIntoView({ block: "nearest" });
    editor.querySelector<HTMLInputElement>('input[aria-label="Handout title"]')?.focus();
  }, [creating, selectedId]);

  const { handleMutationError, refreshAfterSave } = loreMutationFeedback(props);

  async function openHandout(item: HandoutLibraryItem) {
    setSelectedId(item.id);
    setCreating(false);
    deletion.cancel();
    if (item.readByUserIds.includes(props.currentUserId) || opening === item.id) return;
    setOpening(item.id);
    try {
      const updated = await markHandoutRead(item.id, item.updatedAt);
      props.onHandoutsChange((current) => mergeHandoutReadReceipt(current, updated));
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        props.onStatus("The handout changed. Check the latest version before marking it read.");
        await props.onRefreshSharedState().catch(() => props.onStatus("Refresh to see the current handout."));
      } else {
        props.onStatus("Could not mark this handout read. Open it again to retry.");
      }
    } finally {
      setOpening((id) => id === item.id ? "" : id);
    }
  }

  async function saveHandout(input: HandoutDraft, attempt?: LoreCreateAttempt): Promise<boolean> {
    if (busy || !input.title.trim() || !(input.id ? props.canUpdate : props.canCreate)) return false;
    setBusy(true);
    try {
      const send = (revision: string, onReplay?: () => void) => persistHandout(props.campaignId, revision, input, onReplay);
      const updated = await (attempt ? attempt.send(send) : send(props.campaignUpdatedAt));
      if (updated.campaignId !== props.campaignId) return false;
      if (attempt?.retry) {
        // A replay acknowledges the earlier save. Its audience or content can have changed since then.
        props.onStatus("Handout save confirmed. Check the current library.");
      } else {
        props.onHandoutsChange((current) => upsertHandoutItem(current, updated, !input.id));
        setSelectedId(updated.id);
        props.onStatus(`${updated.title} ${input.id ? "updated" : updated.visibility === "gm_only" ? "saved privately" : "shared"}`);
      }
      setCreating(false);
      if (!input.id) void refreshAfterSave("Handout saved. Refresh to update the library.");
      return true;
    } catch (error) {
      await handleMutationError("Handout save failed", error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pageSaved(result: PageClipResult) {
    setClipping(false);
    if (result.destination === "handout") {
      props.onHandoutsChange((current) => upsertHandoutItem(current, result.handout, true));
      setSelectedId(result.handout.id);
      setCreating(false);
      deletion.cancel();
      setQuery("");
      setReadFilter("all");
      setWorldFilter("");
      props.onStatus(props.canPresent ? "Private handout saved. Choose Show to players to present it." : "Private handout saved.");
    } else props.onStatus(`${result.scene.name} saved as an inactive map in Prep.`);
    void refreshAfterSave("Clipping saved. Refresh to load the latest image.");
  }

  async function deleteHandout() {
    if (!selected || !deletion.armed || busy) return;
    setBusy(true);
    try {
      await deleteLibraryHandout(selected.id, selected.updatedAt);
      props.onHandoutsChange((current) => current.filter((item) => item.id !== selected.id));
      setSelectedId("");
      deletion.cancel();
      props.onStatus(`${selected.title} deleted`);
    } catch (error) {
      await handleMutationError("Handout deletion failed", error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-stack lore-panel handout-library-panel" aria-label="Handout Library">
      <div className="lore-page-intro">
        <div className="lore-panel-heading">
          <div>
            <div className="section-title">Handout Library</div>
            <h2>Clues, lore &amp; player handouts</h2>
          </div>
          <div className="admin-actions">
            <button className="ghost-button" type="button" aria-haspopup="dialog" disabled={busy} onClick={() => setClipping(true)}>
              <Scissors size={15} aria-hidden="true" /> Clip a page
            </button>
            {props.canCreate && <button className="primary-button" type="button" aria-label="Create handout" title="Create handout" onClick={() => { setCreating(true); setSelectedId(""); }}><Plus size={15} aria-hidden="true" /> Create handout</button>}
          </div>
        </div>
        <p className="account-summary">{props.canUpdate ? "Keep campaign documents together and choose who can read each one."
          : "Opening a handout from the list marks this edition as read for the GM."}</p>
      </div>

      {clipping && <Suspense fallback={<span role="status">Opening page editor…</span>}>
        <PageClipDialog key={getSessionTransportEpoch()} campaignId={props.campaignId} campaignUpdatedAt={props.campaignUpdatedAt}
          access={props.pageClipAccess ?? { scene: false, handout: false }} close={() => setClipping(false)}
          saved={pageSaved} refresh={props.onRefreshSharedState} />
      </Suspense>}

      {props.loadState === "loading" && <div className="lore-load-state" role="status">Loading handouts…</div>}
      {props.loadState === "error" && (
        <div className="lore-load-state error" role="alert">
          <span>{props.loadError || "Handouts could not be loaded."}</span>
          {props.onRetryLoad && <button className="ghost-button small" type="button" onClick={props.onRetryLoad}>Retry</button>}
        </div>
      )}

      <div className="handout-workspace">
        <div className="handout-navigation">
          <div className="lore-filter-grid">
            <label className="lore-search-field span-full">
              <Search size={14} aria-hidden="true" />
              <span className="sr-only">Search handouts</span>
              <input dir="auto" aria-label="Search handouts" value={query} placeholder="Search title, text, or tags" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <label>
              <span>World</span>
              <select aria-label="Filter handouts by world" value={worldFilter} onChange={(event) => setWorldFilter(event.target.value)}>
                <option value="">All worlds</option>
                <option value="unfiled">Unfiled</option>
                {props.worlds.map((world) => <option key={world.id} value={world.id}>{world.name}</option>)}
              </select>
            </label>
            <label>
              <span>Reading</span>
              <select aria-label="Filter handouts by read state" value={readFilter} onChange={(event) => setReadFilter(event.target.value as HandoutReadFilter)}>
                <option value="all">All</option>
                <option value="unread">Unread</option>
                <option value="read">Read</option>
              </select>
            </label>
          </div>

          <div className="lore-list-heading">
            <span>Library</span>
            <strong>{formatNumber(filtered.length)}</strong>
          </div>
          <div className="handout-list" role="list" aria-label="Handouts">
            {filtered.length === 0 ? (
              <EmptyState icon={<BookOpen size={17} />} text={props.handouts.length > 0 ? "No handouts match these filters." : props.canCreate ? "Create a handout for a clue, a letter, or campaign lore." : "Handouts shared with you will appear here."}
                action={props.handouts.length > 0 ? { label: "Clear filters", run: () => { setQuery(""); setWorldFilter(""); setReadFilter("all"); } } : props.canCreate ? { label: "Create first handout", run: () => { setCreating(true); setSelectedId(""); } } : undefined} />
            ) : filtered.map((item) => {
              const unread = !item.readByUserIds.includes(props.currentUserId);
              return (
                <div role="listitem" key={item.id}>
                  <button draggable={props.canUpdate} onDragStart={(event) => writePinDrag(event.dataTransfer, { targetType: "handout", targetId: item.id })} id={campaignSearchAnchorId("handout", item.id)} className={selectedId === item.id ? "handout-list-item active" : "handout-list-item"} type="button" aria-current={selectedId === item.id ? "true" : undefined} onClick={() => void openHandout(item)}>
                    <span className={unread ? "handout-read-dot unread" : "handout-read-dot"} aria-label={unread ? "Unread" : "Read"} />
                    <span>
                      <strong dir="auto">{item.title}</strong>
                      <small>{visibilityLabel(item.visibility)} · <bdi>{item.tags.slice(0, 2).join(" · ") || "untagged"}</bdi></small>
                    </span>
                    <FileText size={15} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        {(selected || creating) && (
          <div className="handout-content" ref={editorRef}>
            <HandoutEditor
              key={selected?.id ?? "new"}
              campaignId={props.campaignId}
              campaignUpdatedAt={props.campaignUpdatedAt}
              currentUserId={props.currentUserId}
              item={selected}
              worlds={props.worlds}
              members={props.members}
              actors={props.actors}
              assets={props.assets}
              canManage={selected ? props.canUpdate : props.canCreate}
              opening={selected?.id === opening}
              onRead={selected ? () => void openHandout(selected) : undefined}
              busy={busy}
              onSave={saveHandout}
              onCancel={() => { setCreating(false); setSelectedId(""); deletion.cancel(); }}
            />

            {selected && props.canPresent && <PresentToPlayers campaignId={props.campaignId} members={props.members}
              target={{ targetType: "handout", targetId: selected.id, expectedUpdatedAt: selected.updatedAt }}
              savedPreview={<details className="handout-preview">
                <summary>Review saved handout · <bdi>{selected.title}</bdi></summary>
                <MarkdownDocument source={selected.body} label="Saved handout for presentation" />
                <HandoutAssetGallery assets={handoutPresentationImages(selected, props.assets)} />
              </details>} />}
            {selected && props.canDelete && (
              <div className="handout-danger-row">
                <DeleteAction confirmation={deletion} label="Delete handout" keep="Keep handout" busy={busy} onConfirm={deleteHandout} />
              </div>
            )}
          </div>
        )}
        {!selected && !creating && filtered.length > 0 && (
          <div className="handout-content empty-state compact lore-empty-state">
            <BookOpen size={26} aria-hidden="true" />
            <strong>Choose a handout to read it</strong>
            <p>Open a document from the library to see its text and linked images.</p>
          </div>
        )}
      </div>
    </section>
  );
}

export function handoutPayload(input: HandoutDraft) {
  return {
    ...(input.expectedUpdatedAt ? { expectedUpdatedAt: input.expectedUpdatedAt } : {}),
    worldId: input.worldId || (input.id ? null : undefined),
    title: input.title.trim(),
    body: input.body.trim(),
    visibility: input.visibility,
    visibleToUserIds: input.visibility === "specific_players" ? input.visibleToUserIds : [],
    visibleToActorIds: input.visibility === "specific_characters" ? input.visibleToActorIds : [],
    assetIds: input.assetIds,
    tags: parseHandoutTags(input.tags)
  };
}

/** Keep the recoverable browser draft unless the server confirmed the save. */
export async function clearHandoutDraftAfterConfirmedSave<T>(
  draft: T,
  onSave: (value: T) => Promise<boolean>,
  clearDraft: () => void
): Promise<boolean> {
  const saved = await onSave(draft);
  if (saved) clearDraft();
  return saved;
}

export function handoutDraftFromItem(item?: HandoutLibraryItem): HandoutDraft {
  return {
    id: item?.id,
    expectedUpdatedAt: item?.updatedAt,
    worldId: item?.worldId ?? "",
    title: item?.title ?? "",
    body: item?.body ?? "",
    visibility: item?.visibility ?? "public",
    visibleToUserIds: item?.visibility === "specific_players" ? item.visibleToUserIds : [],
    visibleToActorIds: item?.visibility === "specific_characters" ? item.visibleToActorIds : [],
    assetIds: item?.assetIds ?? [],
    tags: item?.tags.join(", ") ?? ""
  };
}

export function HandoutEditor(props: {
  campaignId: string;
  campaignUpdatedAt?: string;
  currentUserId: string;
  item?: HandoutLibraryItem;
  worlds: WorldAtlasWorld[];
  members: Snapshot["members"];
  actors: Actor[];
  assets: MapAsset[];
  canManage: boolean;
  opening?: boolean;
  onRead?(): void;
  busy: boolean;
  onSave(input: HandoutDraft, attempt?: LoreCreateAttempt): Promise<boolean>;
  onCancel(): void;
}) {
  const member = props.canManage && (!props.item || props.item.campaignId === props.campaignId)
    ? loreSeat(props.members, props.campaignId, props.currentUserId,
    props.item ? "handout.update" : "handout.create") : undefined;
  const initial = handoutDraftFromItem(props.item);
  const editor = useLoreDraft({
    member, subject: "Handout", recordId: props.item?.id ?? "new", initial, busy: props.busy,
    legacyKey: localDraftKey("handout", props.campaignId, props.currentUserId, props.item?.id ?? "new"),
    read(value) {
      const draft = storedHandoutDraft(value);
      return draft?.id === props.item?.id ? draft : undefined;
    },
  });
  const draft = props.canManage ? editor.draft : initial;
  const locked = props.busy || editor.creation.pending;
  const stale = Boolean(props.item && props.item.updatedAt !== draft.expectedUpdatedAt);
  const canSaveTargets = draft.visibility !== "specific_players" || draft.visibleToUserIds.length > 0;
  const canSaveCharacters = draft.visibility !== "specific_characters" || draft.visibleToActorIds.length > 0;
  const audience = props.item && member?.permissions.includes("handout.read")
    ? handoutAudience(props.item, props.members, props.actors) : undefined;
  const opened = props.item?.readByUserIds.includes(props.currentUserId);
  const linkedAssets = props.assets.filter((asset) => draft.assetIds.includes(asset.id));
  const updateDraft = editor.update;
  const saveDraft = async () => {
    if (props.busy || stale || !props.canManage || !canSaveTargets || !canSaveCharacters || !draft.title.trim()) return;
    if (!props.item && props.campaignUpdatedAt !== undefined) {
      const attempt = editor.creation.begin(props.campaignUpdatedAt);
      if (attempt && await props.onSave(draft, attempt)) attempt.confirm();
      return;
    }
    await clearHandoutDraftAfterConfirmedSave(draft, props.onSave, editor.reset);
  };
  const discardDraft = () => {
    if (editor.discard()) props.onCancel();
  };

  return (
    <form className="lore-editor handout-editor" aria-label={props.item ? `Edit handout ${props.item.title}` : "Create handout"} onSubmit={(event) => { event.preventDefault(); void saveDraft(); }}>
      <div className="lore-editor-title">
        <strong>{props.item ? "Handout details" : "New handout"}</strong>
        {props.item && <div className="button-row wrap">
          {!props.canManage && (opened ? <span><Check size={14} /> Read</span> : props.onRead &&
            <button className="ghost-button small" type="button" disabled={props.opening || props.busy} onClick={props.onRead}>
              {props.opening ? "Marking read…" : "Mark as read"}
            </button>)}
          <WorkspaceLinkButton campaignId={props.campaignId} kind="handout" id={props.item.id} label={`Copy handout link for ${props.item.title}`} />
        </div>}
      </div>
      {audience && audience.count > 0 && <details className="lore-link-drawer">
        <summary><Eye size={14} aria-hidden="true" /> Player opens · {audience.opened.length} of {audience.count}</summary>
        <p>{audience.opened.length ? audience.opened.map(({ user }) => user.displayName).join(", ") : "No opens recorded yet."}</p>
        <p className="muted-copy">The list covers the saved edition and current audience. Changes to the title, text or images reset these opens.</p>
      </details>}
      {props.canManage && editor.notice}
      {stale && editor.touched && props.item && (
        <div className="lore-load-state error editor-conflict" role="alert">
          <span>This handout changed elsewhere. Review the latest version before discarding your edits.</span>
          <details>
            <summary>Review latest saved handout</summary>
            <p dir="auto"><strong>{props.item.title}</strong></p>
            <MarkdownDocument source={props.item.body} label="Latest saved handout body" />
            <p>World: {props.worlds.find((world) => world.id === props.item?.worldId)?.name ?? "Unfiled"}</p>
            <p>Audience: {visibilityLabel(props.item.visibility)}</p>
            {props.item.visibility === "specific_players" && <p>Players: {props.members.filter((member) => props.item?.visibleToUserIds.includes(member.user.id)).map((member) => member.user.displayName).join(", ") || "None"}</p>}
            {props.item.visibility === "specific_characters" && <p>Characters: {props.actors.filter((actor) => props.item?.visibleToActorIds.includes(actor.id)).map((actor) => actor.name).join(", ") || "None"}</p>}
            <p>Tags: {props.item.tags.join(", ") || "None"}</p>
            <p>Assets: {props.assets.filter((asset) => props.item?.assetIds.includes(asset.id)).map((asset) => asset.name).join(", ") || "None"}</p>
          </details>
          <button className="ghost-button small" type="button" disabled={props.busy} onClick={editor.discard}>Discard draft and load latest</button>
        </div>
      )}
      <label>
        <span>Title</span>
        <input dir="auto" aria-label="Handout title" value={draft.title} readOnly={!props.canManage} disabled={locked} required onChange={(event) => updateDraft((current) => ({ ...current, title: event.target.value }))} />
      </label>
      {props.canManage ? (
        <>
          <label>
            <span>Body</span>
            <textarea dir="auto" aria-label="Handout body" value={draft.body} rows={9} disabled={locked} placeholder="Markdown-friendly handout text" onChange={(event) => updateDraft((current) => ({ ...current, body: event.target.value }))} />
          </label>
          <details className="handout-preview" open={Boolean(draft.body.trim())}>
            <summary>Rendered preview</summary>
            <MarkdownDocument source={draft.body} label={`Preview of ${draft.title || "new handout"}`} />
            <HandoutAssetGallery assets={linkedAssets} />
          </details>
        </>
      ) : (
        <>
          <MarkdownDocument source={draft.body} label={draft.title || "Handout"} />
          <HandoutAssetGallery assets={linkedAssets} />
        </>
      )}
      <div className="lore-filter-grid">
        <label>
          <span>World</span>
          <select aria-label="Handout world" value={draft.worldId} disabled={!props.canManage || locked} onChange={(event) => updateDraft((current) => ({ ...current, worldId: event.target.value }))}>
            <option value="">Unfiled</option>
            {props.worlds.map((world) => <option key={world.id} value={world.id}>{world.name}</option>)}
          </select>
        </label>
        <label>
          <span>Audience</span>
          <select aria-label="Handout visibility" value={draft.visibility} disabled={!props.canManage || locked} onChange={(event) => updateDraft((current) => ({ ...current, visibility: event.target.value as Visibility }))}>
            <option value="public">Everyone</option>
            <option value="gm_only">GM only</option>
            <option value="specific_players">Selected players</option>
            <option value="specific_characters">Character owners</option>
          </select>
        </label>
      </div>
      <label>
        <span>Tags</span>
        <input dir="auto" aria-label="Handout tags" value={draft.tags} readOnly={!props.canManage} disabled={locked} placeholder="lore, quest, session-3" onChange={(event) => updateDraft((current) => ({ ...current, tags: event.target.value }))} />
      </label>

      {draft.visibility === "specific_players" && (
        <fieldset className="lore-target-grid">
          <legend><Users size={13} /> Players who can read</legend>
          {props.members.map((member) => (
            <label key={member.user.id}>
              <input type="checkbox" checked={draft.visibleToUserIds.includes(member.user.id)} disabled={!props.canManage || locked} onChange={(event) => updateDraft((current) => ({ ...current, visibleToUserIds: toggleId(current.visibleToUserIds, member.user.id, event.target.checked) }))} />
              <span>{member.user.displayName}</span>
            </label>
          ))}
        </fieldset>
      )}
      {draft.visibility === "specific_characters" && (
        <fieldset className="lore-target-grid">
          <legend><Users size={13} /> Character owners who can read</legend>
          {props.actors.map((actor) => (
            <label key={actor.id}>
              <input type="checkbox" checked={draft.visibleToActorIds.includes(actor.id)} disabled={!props.canManage || locked} onChange={(event) => updateDraft((current) => ({ ...current, visibleToActorIds: toggleId(current.visibleToActorIds, actor.id, event.target.checked) }))} />
              <span>{actor.name}</span>
            </label>
          ))}
        </fieldset>
      )}

      <details className="lore-link-drawer">
        <summary><Link2 size={14} /> Linked assets <span>{formatNumber(draft.assetIds.length)}</span></summary>
        <div className="lore-target-grid">
          {props.assets.length === 0 ? <span className="account-summary">No campaign assets yet.</span> : props.assets.map((asset) => (
            <label key={asset.id}>
              <input type="checkbox" checked={draft.assetIds.includes(asset.id)} disabled={!props.canManage || locked} onChange={(event) => updateDraft((current) => ({ ...current, assetIds: toggleId(current.assetIds, asset.id, event.target.checked) }))} />
              <span>{asset.name}</span>
            </label>
          ))}
        </div>
      </details>

      {props.canManage && (
        <div className="button-row wrap">
          <button className="primary-button" type="submit" disabled={props.busy || stale || !draft.title.trim() || !canSaveTargets || !canSaveCharacters}>
            <Save size={14} /> {props.item ? "Save handout" : editor.creation.pending ? "Retry handout save" : "Share handout"}
          </button>
          <button className="ghost-button" type="button" disabled={props.busy} onClick={props.onCancel}><Check size={14} /> Close and keep draft</button>
          {editor.touched && <button className="ghost-button" type="button" disabled={props.busy} onClick={discardDraft}><Trash2 size={14} /> Discard draft</button>}
        </div>
      )}
    </form>
  );
}
