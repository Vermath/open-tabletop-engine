import type { LibraryCatalog, LibraryCopyPreview, LibraryItem } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LibraryPicker } from "./library-copy-picker.js";
import { LibraryReview } from "./library-copy-review.js";
import { copyDraft, itemKey, reloadChoices, selectionInfo, selectionLimit, toggleChoice, type Choice } from "./library-copy-selection.js";

const updatedAt = "2026-12-01T10:00:00.000Z";
const source = { id: "source", name: "Chart room", updatedAt };
const image: LibraryItem = {
  kind: "image", id: "art", name: "Ferry route.png", updatedAt, image: { mimeType: "image/png", sizeBytes: 1524 },
  summary: "960 × 540", dependencies: [], omissions: [],
};
const note: LibraryItem = {
  kind: "handout", id: "clue", name: "Ferry route", updatedAt, summary: "63 characters",
  dependencies: [{ kind: "image", id: "art", relation: "attachment" }], omissions: [],
};
const map: LibraryItem = {
  kind: "scene", id: "map", name: "Night crossing", updatedAt, summary: "1200 × 800",
  dependencies: [{ kind: "image", id: "art", relation: "background" }, { kind: "handout", id: "clue", relation: "pin" }],
  omissions: ["Tokens omitted (2)"],
};
const items = [map, image, note];
const catalog: LibraryCatalog = {
  destination: { id: "destination", name: "Other table", updatedAt }, sources: [source], items, unavailable: 0,
};

describe("library selection", () => {
  it("offers nested encounter, map and art dependencies exactly once and never picks a partial over-limit group", () => {
    const encounter: LibraryItem = {
      kind: "encounter", id: "ambush", name: "Bridge ambush", updatedAt, summary: "2 threats", omissions: [],
      dependencies: [{ kind: "scene", id: "map", relation: "encounter map" }],
    };
    const journal: LibraryItem = {
      kind: "journal", id: "prep", name: "Prep", updatedAt, summary: "A note", omissions: [],
      dependencies: [{ kind: "encounter", id: "ambush", relation: "journal link" }],
    };
    const withCycle = { ...map, dependencies: [...map.dependencies, { kind: "journal" as const, id: "prep", relation: "pin" as const }] };
    const choices = [{ item: journal, name: "Rewritten" }];
    const records = [encounter, journal, image, withCycle, note];
    const info = selectionInfo(records, choices);
    expect(info.group.extra?.map(({ item }) => item.id)).toEqual(["ambush", "map", "art", "clue"]);
    expect(info.group.result?.[0]).toBe(choices[0]);
    expect(choices).toHaveLength(1);
    const full = selectionInfo(records, info.group.result!);
    expect(full.group.extra).toEqual([]);
    expect(full.bytes).toBe(1524);
    const blocked = selectionInfo(records.concat({ ...image, image: { ...image.image!, sizeBytes: 99_000_000 } }), choices);
    expect(blocked.group.problem).toContain("48 MiB");
    expect(blocked.group.result).toBeUndefined();
    const tooMany = Array.from({ length: selectionLimit - 1 }, (_, index) => ({ item: { ...journal, id: "journal" + index } }));
    expect(selectionInfo(records, tooMany).group.result).toBeUndefined();
  });

  it("shows the local rating, exact roster and independent map choice for an encounter", () => {
    const item: LibraryItem = { ...map, kind: "encounter", id: "ambush", name: "Ambush", summary: "3 threats", omissions: [],
      dependencies: [{ kind: "scene", id: "map", relation: "encounter map" }] };
    const preview: LibraryCopyPreview = {
      fingerprint: "b".repeat(64), credits: { title: "Credits", body: "Original" }, imageBytes: 0,
      items: [{ id: item.id, name: item.name, kind: item.kind, details: "Encounter summary", linked: 1, omitted: 0,
        encounter: { roster: [{ name: "Animated Armor", count: 3 }], partySize: 5, difficulty: "easy" } },
      { id: map.id, name: map.name, kind: map.kind, details: "", linked: 0, omitted: 1 }],
    };
    const markup = renderToStaticMarkup(<LibraryReview preview={preview} choices={[{ item }, { item: map }]} destination="South"
      confirmed={false} confirm={vi.fn()} locked={false} />);
    for (const text of ["easy · 5 local characters", "3 × Animated Armor", "Separate map copies · Night crossing", "Encounter summary"]) {
      expect(markup).toContain(text);
    }
  });

  it("keeps direct links opt-in and charges shared image bytes once", () => {
    const sceneOnly = toggleChoice([], map);
    expect(sceneOnly.map((row) => row.item)).toEqual([map]);
    expect(selectionInfo(items, sceneOnly)).toMatchObject({ bytes: 0, omitted: 2 });
    const alsoNote = toggleChoice(sceneOnly, note);
    const pending = selectionInfo(items, alsoNote);
    expect(pending.linked).toHaveLength(2);
    expect(pending.linked[0]).toEqual({ item: image, relations: ["background", "attachment"] });
    expect(pending.omitted).toBe(2);
    const all = toggleChoice(alsoNote, image);
    expect(selectionInfo(items, all)).toMatchObject({ bytes: image.image!.sizeBytes, omitted: 0 });
    expect(toggleChoice(all, image)).toEqual(alsoNote);
  });

  it("distinguishes identical IDs across types, observes the batch limit and allows removal when full", () => {
    expect(itemKey({ kind: "image", id: "shared" })).not.toBe(itemKey({ kind: "scene", id: "shared" }));
    const choices = Array.from({ length: selectionLimit }, (_, i) => ({ item: { ...map, id: "map-" + i } }));
    expect(toggleChoice(choices, note)).toBe(choices);
    expect(toggleChoice(choices, choices[0]!.item)).toHaveLength(selectionLimit - 1);
  });

  it("preserves deliberate names across reloads and sends fresh revisions with no inline source data", () => {
    const next = { ...map, updatedAt: "2026-12-01T11:00:00.000Z" };
    const previous: Choice[] = [{ item: image }, { item: map, name: "  Ferry landing " }, { item: note, name: note.name }];
    const choices = reloadChoices([note, next], previous);
    expect(choices.map(({ item }) => item)).toEqual([next, note]);
    expect(copyDraft(catalog, source, choices, "  Original work  ")).toEqual({
      sourceCampaignId: "source", expectedUpdatedAt: updatedAt, expectedSourceUpdatedAt: updatedAt, credit: "Original work",
      selection: [
        { kind: "scene", id: "map", name: "Ferry landing", expectedUpdatedAt: next.updatedAt },
        { kind: "handout", id: "clue", expectedUpdatedAt: updatedAt },
      ],
    });
  });

  it("renders labelled choices and unchecked related records beside the credit field", () => {
    const choices = [{ item: map }];
    const markup = renderToStaticMarkup(<LibraryPicker catalog={catalog} choices={choices} choose={vi.fn()}
      info={selectionInfo(items, choices)} credit="" setCredit={vi.fn()} selectedOnly={false} showSelected={vi.fn()} />);
    expect(markup).toContain('aria-label="Scene · Night crossing"');
    expect(markup).toContain('aria-label="Linked Image · Ferry route.png"');
    expect(markup).toContain('aria-label="Linked Handout · Ferry route"');
    expect((markup.match(/checked=""/g) ?? [])).toHaveLength(1);
    expect(markup).toContain("Source credit");
  });

  it("renders selected source text literally, explicit omissions and an unchecked approval", () => {
    const preview: LibraryCopyPreview = {
      fingerprint: "a".repeat(64), credits: { title: "Original work", body: "Credit by the Harbor Society" }, imageBytes: 0,
      items: [{ id: "map", name: "Sundown", kind: "scene", details: "<img src=x>", linked: 0, omitted: 2 }],
    };
    const markup = renderToStaticMarkup(<LibraryReview preview={preview} choices={[{ item: map }]} destination="Other table"
      confirmed={false} confirm={vi.fn()} locked={false} />);
    expect(markup).toContain("&lt;img src=x&gt;");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("Ferry route");
    expect(markup).toContain("Tokens omitted (2)");
    expect(markup).toContain("2 unchecked links omitted");
    expect(markup).toContain("Credit by the Harbor Society");
    expect(markup).toContain("Other table");
    expect(markup).not.toContain('checked=""');
  });
});
