import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { JournalEntry } from "@open-tabletop/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { currentJournalBacklinks, clearJournalDraftAfterConfirmedSave, JournalEntryEditor, JournalPanel, journalDraftPayload, journalHierarchyRows, journalSearch, journalSummary, journalLinkDisplay, journalRevisionStateKey, journalUpdateIdempotencyKey, journalVisibilityHasTargets, storedJournalDraft, type JournalDraft } from "./journal-panel.js";
import { localDraftKey, removeLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { journalWriterAccess } from "./journal-commands.js";
import { loadLocale } from "./i18n.js";

const draftMember: CampaignMemberInfo = {
  id: "seat-a", campaignId: "campaign-a", userId: "user-a", role: "gm", active: true, user: { id: "user-a", displayName: "GM" },
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  permissions: ["campaign.read", "journal.read", "journal.readSecret", "journal.create", "journal.update"],
};

describe("journal visibility targeting", () => {
  const writer: CampaignMemberInfo = {
    ...draftMember, role: "player", permissions: ["campaign.read", "journal.read", "journal.create", "journal.update"],
  };

  const render = (member: CampaignMemberInfo, canCreate = true, journals: JournalEntry[] = []) => renderToStaticMarkup(createElement(JournalPanel, {
    campaignId: member.campaignId, currentUserId: member.userId, members: [member],
    notebook: { session: new Map(), scenes: [], openActor() {}, openScene() {} }, onOpenJournal() {},
    journals, actors: [], linkTargets: [], canCreate, canUpdate: true, canDelete: false,
    canReadHistory: member.permissions.includes("journal.readSecret"), canCanonReview: false,
    onCreate: async () => undefined, onUpdate: async () => undefined, onDelete: async () => undefined,
    onGenerateRecap: async () => undefined, onCanonReview: async () => undefined,
  }));

  const entries = (["gm_only", "public", "specific_players", "specific_characters"] as const)
    .map((visibility, index): JournalEntry => ({
      id: "entry-" + index, campaignId: writer.campaignId, kind: index === 0 ? "folder" : "entry",
      parentId: index === 1 ? "entry-0" : undefined,
      title: "Entry " + index, body: index === 1 ? "Café in town" : "", tags: index === 2 ? ["quest"] : [],
      visibility, visibleToUserIds: [], visibleToActorIds: [], createdBy: writer.userId, updatedBy: writer.userId,
      createdAt: writer.createdAt, updatedAt: writer.updatedAt,
    }));

  it("uses localized record and folder counts, and precise audiences for both GM and player", async () => {
    try {
      for (const language of ["en", "es"] as const) {
        await loadLocale(language);
        const spanish = language === "es";
        expect(journalSummary(0, 0)).toEqual(spanish ? { records: "0 registros", folders: "0 carpetas" } : { records: "0 records", folders: "0 folders" });
        expect(journalSummary(1, 1)).toEqual(spanish ? { records: "1 registro", folders: "1 carpeta" } : { records: "1 record", folders: "1 folder" });
        expect(journalSummary(3, 2)).toEqual(spanish ? { records: "3 registros", folders: "2 carpetas" } : { records: "3 records", folders: "2 folders" });
        const gm = render(draftMember, false, entries);
        const player = render(writer, false, entries.slice(1));
        expect(gm).toContain(spanish ? "Solo DJ" : "GM only");
        expect(player).not.toContain(spanish ? "Carpeta · Solo DJ" : "Folder · GM only");
        for (const view of [player, gm]) {
          expect(view).toContain(spanish ? "1 público" : "1 public");
          expect(view).not.toMatch(/gm_only|specific_players|specific_characters/);
          for (const label of spanish ? ["Todos", "Jugadores seleccionados", "Propietarios de los personajes seleccionados"]
            : ["Everyone", "Selected players", "Owners of selected characters"]) expect(view).toContain(label);
        }
      }
    } finally { await loadLocale("en"); }
  });

  it("finds titles, text and tags within the supplied hierarchy without adding an absent parent", () => {
    const rows = journalHierarchyRows(entries);
    expect(journalSearch(rows, "  ")).toBeUndefined();
    expect(journalSearch(rows, "ENTRY 3")).toEqual(new Set(["entry-3"]));
    expect(journalSearch(rows, "café")).toEqual(new Set(["entry-0", "entry-1"]));
    expect(journalSearch(rows, "quest")).toEqual(new Set(["entry-2"]));
    expect(journalSearch(journalHierarchyRows(entries.slice(1)), "town")).toEqual(new Set(["entry-1"]));
  });

  it("keeps the GM audience by default and points a player to My notes before submitting", () => {
    const player = render(writer);
    expect(player).toMatch(/<option value="gm_only" selected="">GM only/);
    expect(player).toContain("This record goes to GMs.");
    expect(player).toContain("For private writing, use <strong>My notes</strong>");
    expect(render(draftMember)).not.toContain("This record goes to GMs.");
  });

  it("only recovers the active player author's own new writing under the current creation grant", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const draft: JournalDraft = {
      kind: "entry", title: "My unshared clue", body: "For the GM", visibility: "gm_only",
      visibleToUserIds: [], visibleToActorIds: [], tags: "clue", links: [],
    };
    vi.stubGlobal("window", { localStorage: storage });
    try {
      const key = localDraftKeyForSeat("journal-create", writer, "author", writer.updatedAt)!;
      writeLocalDraft(localDraftKeyForSeat("journal-create", writer)!, { ...draft, title: "From secret access" });
      writeLocalDraft(localDraftKey("journal-create", writer.campaignId, writer.userId), { ...draft, title: "Legacy copy" });
      expect(render(writer)).not.toMatch(/From secret access|Legacy copy|Recover for review/);
      writeLocalDraft(key, draft);
      expect(render(writer)).toContain("My unshared clue");
      expect(render(writer, false)).not.toContain("My unshared clue");
      const changes: Partial<CampaignMemberInfo>[] = [
        { active: false }, { permissions: ["campaign.read", "journal.read"] }, { permissions: draftMember.permissions },
        { updatedAt: "2026-01-02T00:00:00Z" }, { id: "rejoined" }, { role: "gm" },
      ];
      for (const change of changes) expect(render({ ...writer, ...change })).not.toContain("My unshared clue");
      writeLocalDraft(key, { ...draft, expectedUpdatedAt: writer.updatedAt });
      expect(render(writer)).not.toContain("My unshared clue");
    } finally { vi.unstubAllGlobals(); }
  });

  it("warns an editor before saving outside their audience and allows the choice", () => {
    const render = (visibleToUserIds: string[]) => renderToStaticMarkup(createElement(JournalEntryEditor, {
      campaignId: writer.campaignId, currentUserId: writer.userId, members: [writer],
      journal: {
        id: "message", campaignId: writer.campaignId, title: "Clue", body: "", visibility: "specific_players",
        visibleToUserIds, visibleToActorIds: [], tags: [], createdAt: writer.createdAt, updatedAt: writer.updatedAt,
        createdBy: writer.userId, updatedBy: writer.userId,
      },
      folders: [], actors: [], linkTargets: [], busy: false, onSave: async () => true, onSaved() {}, onCancel() {},
    }));
    const hidden = render(["friend"]);
    expect(hidden).toContain("You won’t see it in your journal after saving.");
    expect(hidden).toMatch(/<button class="primary-button" type="submit">/);
    expect(render([writer.userId])).not.toContain("after saving.");
  });

  it("requires journal read, looks only at the active audience and matches owners in this campaign", () => {
    const hero = { id: "hero", campaignId: writer.campaignId, ownerUserId: writer.userId };
    const audience = { visibility: "specific_characters" as const, visibleToUserIds: [writer.userId], visibleToActorIds: [hero.id] };
    expect(journalWriterAccess(audience, writer, [hero])).toBe("readable");
    expect(journalWriterAccess(audience, writer, [{ ...hero, campaignId: "elsewhere" }])).toBe("specific_characters");
    expect(journalWriterAccess(audience, draftMember, [])).toBe("readable");
    expect(journalWriterAccess({ ...audience, visibility: "public" }, writer, [])).toBe("readable");
    expect(journalWriterAccess(audience, { ...writer, permissions: ["journal.readSecret"] }, [hero])).toBe("unavailable");
  });

  it("requires a matching target for scoped visibility", () => {
    expect(journalVisibilityHasTargets("public", [], [])).toBe(true);
    expect(journalVisibilityHasTargets("gm_only", [], [])).toBe(true);
    expect(journalVisibilityHasTargets("specific_players", [], [])).toBe(false);
    expect(journalVisibilityHasTargets("specific_players", ["user_1"], [])).toBe(true);
    expect(journalVisibilityHasTargets("specific_characters", [], [])).toBe(false);
    expect(journalVisibilityHasTargets("specific_characters", [], ["actor_1"])).toBe(true);
  });

  it("keeps create failures visible and retryable instead of logging them only to the console", () => {
    const panelSource = readFileSync(resolve(__dirname, "journal-panel.tsx"), "utf8");
    expect(panelSource).toContain("setCreateError(errorMessage(createFailure))");
    expect(panelSource).toContain('role="alert">Journal creation failed:');
    expect(panelSource).not.toContain("createEntry().catch(console.error)");
  });

  it("normalizes editable journal fields without leaking stale visibility targets", () => {
    expect(journalDraftPayload({
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      kind: "entry",
      title: " Updated clue ",
      body: " Keep the bell safe. ",
      visibility: "specific_characters",
      visibleToUserIds: ["usr-1"],
      visibleToActorIds: ["actor-1", "actor-1"],
      tags: "clue, bell, clue",
      links: []
    })).toEqual({
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      kind: "entry",
      parentId: null,
      title: "Updated clue",
      body: "Keep the bell safe.",
      visibility: "specific_characters",
      visibleToUserIds: [],
      visibleToActorIds: ["actor-1"],
      tags: ["clue", "bell"],
      links: []
    });
  });

  it("reuses a retry key for one draft but allocates a different opaque key for a corrected draft at the same revision", () => {
    const draft: JournalDraft = {
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      kind: "entry",
      title: "Vault clue",
      body: "First wording",
      visibility: "public",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: "clue",
      links: []
    };
    const first = journalUpdateIdempotencyKey("journal-1", draft);
    const retry = journalUpdateIdempotencyKey("journal-1", { ...draft });
    const corrected = journalUpdateIdempotencyKey("journal-1", { ...draft, body: "Corrected wording" });
    expect(retry).toBe(first);
    expect(corrected).not.toBe(first);
    expect(corrected).not.toContain("Corrected wording");
  });

  it("resets transient editor, history, and retry state when a realtime journal revision arrives", () => {
    const before = journalRevisionStateKey({ updatedAt: "2026-01-01T00:00:00.000Z", canonStatus: "in_review" });
    const revised = journalRevisionStateKey({ updatedAt: "2026-01-01T00:01:00.000Z", canonStatus: "in_review" });
    const reviewed = journalRevisionStateKey({ updatedAt: "2026-01-01T00:01:00.000Z", canonStatus: "canonical" });
    const panelSource = readFileSync(resolve(__dirname, "journal-panel.tsx"), "utf8");

    expect(revised).not.toBe(before);
    expect(reviewed).not.toBe(revised);
    expect(panelSource).toContain("}, [revisionStateKey]);");
    expect(panelSource).toContain("setHistory(null)");
    expect(panelSource).toContain("deleteKeyRef.current = null");
    expect(panelSource).toContain("reviewAttemptRef.current = null");
    expect(panelSource).toContain("<JournalEntryEditor key={props.journal.id}");
  });

  it("shows journal lifecycle controls only to seats with matching permissions", () => {
    const journal: JournalEntry = {
      id: "journal-1",
      campaignId: "camp-1",
      title: "Vault clue",
      body: "Ring the bell.",
      visibility: "public",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: ["clue"],
      createdBy: "usr-1",
      updatedBy: "usr-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z"
    };
    const props = {
      campaignId: "camp-1",
      currentUserId: "usr-1",
      journals: [journal],
      members: [],
      actors: [],
      linkTargets: [],
      title: "",
      setTitle: () => undefined,
      body: "",
      setBody: () => undefined,
      visibility: "gm_only" as const,
      setVisibility: () => undefined,
      tags: "",
      setTags: () => undefined,
      onCreate: async () => undefined,
      onUpdate: async () => undefined,
      onDelete: async () => undefined,
      onGenerateRecap: async () => undefined,
      onCanonReview: async () => undefined,
      canCreate: false,
      canReadHistory: false,
      canCanonReview: false
    };
    const reader = renderToStaticMarkup(createElement(JournalPanel, { ...props, canUpdate: false, canDelete: false }));
    const editor = renderToStaticMarkup(createElement(JournalPanel, { ...props, canUpdate: true, canDelete: true }));

    expect(reader).not.toContain(" Edit</button>");
    expect(reader).not.toContain(" Delete</button>");
    expect(editor).toContain(" Edit</button>");
    expect(editor).toContain(" Delete</button>");
  });

  it("orders visible folder hierarchies without relying on array order", () => {
    const base: JournalEntry = {
      id: "entry-child",
      campaignId: "camp-1",
      parentId: "folder-lore",
      kind: "entry",
      title: "Ancient bell",
      body: "Ring it once.",
      visibility: "public",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: [],
      links: [],
      revision: 1,
      canonStatus: "in_review",
      createdBy: "usr-1",
      updatedBy: "usr-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z"
    };
    const folder: JournalEntry = { ...base, id: "folder-lore", parentId: undefined, kind: "folder", title: "Lore" };
    expect(journalHierarchyRows([base, folder])).toEqual([
      { journal: folder, depth: 0 },
      { journal: base, depth: 1 }
    ]);
  });

  it("renders typed links plus permission-gated history and canon review controls", () => {
    const journal: JournalEntry = {
      id: "journal-linked",
      campaignId: "camp-1",
      kind: "entry",
      title: "Founder",
      body: "The founder sealed the vault.",
      visibility: "public",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: ["lore"],
      links: [{ id: "link-founder", targetType: "actor", targetId: "actor-founder", label: "Founder" }],
      revision: 3,
      canonStatus: "canonical",
      createdBy: "usr-1",
      updatedBy: "usr-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z"
    };
    const common = {
      campaignId: "camp-1", currentUserId: "usr-1",
      journals: [journal], members: [], actors: [], linkTargets: [{ type: "actor" as const, id: "actor-founder", label: "Elian Vale" }], title: "", setTitle: () => undefined,
      body: "", setBody: () => undefined, visibility: "gm_only" as const, setVisibility: () => undefined,
      tags: "", setTags: () => undefined, onCreate: async () => undefined, onUpdate: async () => undefined,
      onDelete: async () => undefined, onGenerateRecap: async () => undefined, onCanonReview: async () => undefined,
      canCreate: false, canUpdate: false, canDelete: false
    };
    const player = renderToStaticMarkup(createElement(JournalPanel, { ...common, canReadHistory: false, canCanonReview: false }));
    const gm = renderToStaticMarkup(createElement(JournalPanel, { ...common, canReadHistory: true, canCanonReview: true }));
    expect(player).toContain("Knowledge graph");
    expect(player).toContain("Elian Vale");
    expect(player).toContain("Founder");
    expect(player).not.toContain("History</button>");
    expect(player).not.toContain("Campaign canon review");
    expect(gm).toContain("History</button>");
    expect(gm).toContain("Campaign canon review");
  });

  it("resolves typed graph targets while preserving relationship labels", () => {
    expect(journalLinkDisplay(
      { id: "link-one", targetType: "scene", targetId: "scene-one", label: "Located in" },
      [{ type: "scene", id: "scene-one", label: "Ember Vault" }],
    )).toEqual({ type: "scene", target: "Ember Vault", relationship: "Located in" });
  });

  it("validates versioned journal drafts and wires create and edit recovery", () => {
    const draft = storedJournalDraft({
      kind: "entry",
      title: "Recovered clue",
      body: "Keep the bell safe.",
      visibility: "gm_only",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: "clue",
      links: []
    });
    const panelSource = readFileSync(resolve(__dirname, "journal-panel.tsx"), "utf8");
    expect(draft?.title).toBe("Recovered clue");
    expect(storedJournalDraft({ ...draft, links: [{ id: 42 }] })).toBeUndefined();
    expect(panelSource).toContain('localDraftKey("journal-create"');
    expect(panelSource).toContain('localDraftKey("journal-edit"');
    expect(panelSource).toContain("Discard journal draft");
    expect(panelSource).toContain("Close and keep draft");
  });

  it("renders campaign and user scoped create drafts without carrying A into B", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const priorWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
    try {
      const draft: JournalDraft = {
        kind: "entry",
        title: "Campaign A clue",
        body: "Only user A should recover this.",
        visibility: "gm_only",
        visibleToUserIds: [],
        visibleToActorIds: [],
        tags: "clue",
        links: [],
      };
      writeLocalDraft(localDraftKeyForSeat("journal-create", draftMember)!, draft, storage);
      const renderPanel = (campaignId: string, currentUserId: string, member: CampaignMemberInfo = draftMember) => renderToStaticMarkup(createElement(JournalPanel, {
        campaignId,
        currentUserId,
        journals: [],
        members: [member],
        actors: [],
        linkTargets: [],
        onCreate: async () => undefined,
        onUpdate: async () => undefined,
        onDelete: async () => undefined,
        onGenerateRecap: async () => undefined,
        onCanonReview: async () => undefined,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
        canReadHistory: true,
        canCanonReview: true,
      }));

      const campaignAUserA = renderPanel("campaign-a", "user-a");
      const campaignBUserA = renderPanel("campaign-b", "user-a");
      const campaignAUserB = renderPanel("campaign-a", "user-b");

      expect(campaignAUserA).toContain("Campaign A clue");
      expect(campaignAUserA).toContain("Journal draft saved in this browser");
      expect(campaignBUserA).not.toContain("Campaign A clue");
      expect(campaignAUserB).not.toContain("Campaign A clue");
      for (const member of [{ ...draftMember, id: "fresh" }, { ...draftMember, role: "player" as const },
        { ...draftMember, active: false }, { ...draftMember, permissions: [] }]) {
        expect(renderPanel("campaign-a", "user-a", member)).not.toContain("Campaign A clue");
      }
    } finally {
      if (priorWindow === undefined) Reflect.deleteProperty(globalThis, "window");
      else Object.defineProperty(globalThis, "window", { configurable: true, value: priorWindow });
    }
  });

  it("stops showing fetched backlink titles and relationships when their sources change or disappear", () => {
    const entry: JournalEntry = {
      id: "target", campaignId: "campaign-a", title: "Plaza", body: "", visibility: "public",
      visibleToActorIds: [], visibleToUserIds: [], tags: [], createdBy: "gm", updatedBy: "gm",
      createdAt: draftMember.createdAt, updatedAt: draftMember.updatedAt,
    };
    const oldLink = { id: "link-a", targetType: "journal" as const, targetId: entry.id, label: "Secret relationship" };
    const fetched = [{ sourceEntryId: "source", sourceTitle: "Hidden", link: oldLink }];
    const link = { ...oldLink, label: "Updated" };
    const source = { ...entry, id: "source", title: "Visible", links: [link] };
    const records = new Map([[source.id, source]]);
    expect(currentJournalBacklinks(records, entry, fetched)).toEqual([{ sourceEntryId: source.id, sourceTitle: "Visible", link }]);
    source.links = [];
    expect(currentJournalBacklinks(records, entry, fetched)).toEqual([]);
    records.clear();
    expect(currentJournalBacklinks(records, entry, fetched)).toEqual([]);
  });

  it("restores a review note only for the same reviewer and requires a fresh decision on the current revision", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const priorWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
    try {
      const reviewer: CampaignMemberInfo = { ...draftMember, permissions: [...draftMember.permissions, "campaign.update"] };
      const journal: JournalEntry = {
        id: "review", campaignId: reviewer.campaignId, title: "River", body: "The tide is rising.", visibility: "public",
        visibleToActorIds: [], visibleToUserIds: [], tags: [], createdBy: "gm", updatedBy: "gm", canonStatus: "in_review",
        canonReviewNote: "Prior decision", createdAt: reviewer.createdAt, updatedAt: reviewer.updatedAt,
      };
      const render = (member: CampaignMemberInfo, entry = journal, canCanonReview = true) => renderToStaticMarkup(createElement(JournalPanel, {
        campaignId: journal.campaignId, currentUserId: reviewer.userId, journals: [entry], members: [member], actors: [], linkTargets: [],
        onCreate: async () => undefined, onUpdate: async () => undefined, onDelete: async () => undefined,
        onGenerateRecap: async () => undefined, onCanonReview: async () => undefined,
        canCreate: false, canUpdate: false, canDelete: false, canReadHistory: false, canCanonReview,
      }));
      expect(render(reviewer)).toContain("Prior decision");
      const key = localDraftKeyForSeat("journal-review", reviewer, journal.id)!;
      writeLocalDraft(key, { note: "Private thought", revision: journalRevisionStateKey(journal), status: "canonical" }, storage);
      const restored = render(reviewer);
      expect(restored).toContain("Private thought");
      expect(restored).toContain('value="in_review" selected');
      expect(restored).not.toContain("Discard draft and load latest review");
      const stale = render(reviewer, { ...journal, updatedAt: "2026-01-02T00:00:00Z" });
      expect(stale).toContain("Private thought");
      expect(stale).toContain("Prior decision");
      expect(stale).toContain("Discard draft and load latest review");
      expect(stale).toMatch(/<button[^>]+disabled=""[^>]*>[^<]*<svg[^]*?Apply review/);
      expect(render(draftMember)).not.toContain("Private thought");
      expect(render({ ...reviewer, id: "new-seat" })).not.toContain("Private thought");
      expect(render({ ...reviewer, role: "player" })).not.toContain("Private thought");
      expect(render(reviewer, journal, false)).not.toContain("Private thought");
      writeLocalDraft(key, { note: "x".repeat(501), revision: journalRevisionStateKey(journal) }, storage);
      expect(render(reviewer)).not.toContain("x".repeat(501));
    } finally {
      if (priorWindow === undefined) Reflect.deleteProperty(globalThis, "window");
      else Object.defineProperty(globalThis, "window", { configurable: true, value: priorWindow });
    }
  });

  it("renders journal edits as immutable while an async save is pending", () => {
    const journal: JournalEntry = {
      id: "journal-saving",
      campaignId: "campaign-a",
      kind: "entry",
      title: "Saving clue",
      body: "Wait for confirmation.",
      visibility: "public",
      visibleToUserIds: [],
      visibleToActorIds: [],
      tags: ["clue"],
      links: [],
      revision: 1,
      canonStatus: "draft",
      createdBy: "user-a",
      updatedBy: "user-a",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const html = renderToStaticMarkup(createElement(JournalEntryEditor, {
      campaignId: "campaign-a",
      currentUserId: "user-a",
      journal,
      folders: [],
      members: [],
      actors: [],
      linkTargets: [],
      busy: true,
      onSave: async () => true,
      onSaved: () => undefined,
      onCancel: () => undefined,
    }));

    expect(html).toMatch(/aria-label="Edit journal title"[^>]*disabled/);
    expect(html).toMatch(/aria-label="Edit journal body"[^>]*disabled/);
    expect(html).toMatch(/class="operator-section journal-links-editor"[^>]*disabled/);
    expect(html).toContain("Save changes</button>");
  });

  it("renders the recovered journal edit after an error and clears it only after success", async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const priorWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
    try {
      const journal: JournalEntry = {
        id: "journal-recovery",
        campaignId: "campaign-a",
        kind: "entry",
        title: "Server title",
        body: "Server body",
        visibility: "gm_only",
        visibleToUserIds: [],
        visibleToActorIds: [],
        tags: ["prep"],
        links: [],
        revision: 1,
        canonStatus: "draft",
        createdBy: "user-a",
        updatedBy: "user-a",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
      const draft: JournalDraft = {
        expectedUpdatedAt: journal.updatedAt,
        kind: "entry",
        title: "Recovered edit",
        body: "Do not lose this text.",
        visibility: "gm_only",
        visibleToUserIds: [],
        visibleToActorIds: [],
        tags: "prep",
        links: [],
      };
      const key = localDraftKeyForSeat("journal-edit", draftMember, journal.id)!;
      writeLocalDraft(key, draft, storage);
      const renderEditor = () => renderToStaticMarkup(createElement(JournalEntryEditor, {
        campaignId: "campaign-a",
        currentUserId: "user-a",
        journal,
        folders: [],
        members: [draftMember],
        actors: [],
        linkTargets: [],
        busy: false,
        onSave: async () => false,
        onSaved: () => undefined,
        onCancel: () => undefined,
      }));

      expect(renderEditor()).toContain("Recovered edit");
      await expect(clearJournalDraftAfterConfirmedSave(draft, async () => false, () => removeLocalDraft(key, storage))).resolves.toBe(false);
      expect(renderEditor()).toContain("Recovered edit");
      await expect(clearJournalDraftAfterConfirmedSave(draft, async () => { throw new Error("offline"); }, () => removeLocalDraft(key, storage))).rejects.toThrow("offline");
      expect(renderEditor()).toContain("Recovered edit");
      await expect(clearJournalDraftAfterConfirmedSave(draft, async () => true, () => removeLocalDraft(key, storage))).resolves.toBe(true);
      const afterSuccess = renderEditor();
      expect(afterSuccess).toContain("Server title");
      expect(afterSuccess).not.toContain("Recovered edit");
      expect(afterSuccess).not.toContain("Journal edit draft saved in this browser");
    } finally {
      if (priorWindow === undefined) Reflect.deleteProperty(globalThis, "window");
      else Object.defineProperty(globalThis, "window", { configurable: true, value: priorWindow });
    }
  });
});
