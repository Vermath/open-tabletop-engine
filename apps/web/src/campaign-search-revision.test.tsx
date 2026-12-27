import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadLocale } from "./i18n.js";
import type { RulesSystemNames } from "./rules-system-label.js";
import { CampaignSearchPanel, campaignSearchPageSize, type CampaignSearchResult, type searchCampaignRecords } from "./campaign-search-panel.js";

// Capture the first render before effects and the debounced request run.
const hooks = vi.hoisted(() => ({ index: 0, slots: [] as unknown[], effects: [] as (() => void)[] }));
vi.mock("react", async () => {
  function useRef<T>(value: T) {
    return (hooks.slots[hooks.index++] ??= { current: value }) as { current: T };
  }
  function useState<T>(initial: T) {
    const slot = useRef(initial);
    return [slot.current, (next: T) => { slot.current = next; }];
  }
  function useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
    const slot = useRef<{ deps: unknown[]; cleanup?: () => void } | undefined>(undefined);
    if (slot.current && deps.every((value, i) => Object.is(value, slot.current?.deps[i]))) return;
    hooks.effects.push(() => {
      slot.current?.cleanup?.();
      slot.current = { deps, cleanup: effect() };
    });
  }
  return { ...await vi.importActual<typeof import("react")>("react"), useRef, useState, useEffect, useMemo: (create: () => unknown) => create() };
});

function result(id: string): CampaignSearchResult {
  return { id, type: "chat", title: "Whisper", snippet: id, updatedAt: "2026-07-18T00:00:00Z",
    score: 1, matchKind: "title", target: { type: "chat", id, sourceKind: "campaign" } };
}

function search(systems?: RulesSystemNames) {
  const request = vi.fn<typeof searchCampaignRecords>();
  const onOpenResult = vi.fn();
  function render(revision = 1) {
    hooks.index = 0;
    const view = CampaignSearchPanel({ campaignId: "campaign", systems, worlds: [], revision, request, onOpenResult });
    const html = renderToStaticMarkup(view);
    const buttons: (() => void)[] = [];
    let query!: (value: string) => void;
    function inspect(node: unknown): void {
      if (Array.isArray(node)) return node.forEach(inspect);
      const element = node as { type: string; props: {
        onChange(event: { target: { value: string } }): void; onClick(): void; children?: unknown;
      } };
      if (!element?.props) return;
      if (element.type === "button") buttons.push(element.props.onClick);
      if (element.type === "input") query = value => element.props.onChange({ target: { value } });
      inspect(element.props.children);
    }
    inspect(view);
    hooks.effects.splice(0).forEach(effect => effect());
    return { html, buttons, query };
  }
  render().query("watch");
  return { render, request, onOpenResult };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  hooks.slots.length = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("shows localized audiences and rules names without changing search destinations", async () => {
  const { render, request, onOpenResult } = search([{ id: "moon-rules", name: "Moonlight II" }]);
  const records = (["public", "gm_only", "specific_players", "specific_characters", "whisper"] as const)
    .map((visibility, i) => ({ ...result("note-" + i), visibility }));
  const systems = ["generic-fantasy", "dnd-5e-srd", "moon-rules", "archived_rules"];
  const items = systems.map((systemId, i): CampaignSearchResult => ({
    ...result("item-" + i), type: "item", target: { type: "item", id: "item-" + i, sourceKind: "campaign", systemId },
  }));
  request.mockResolvedValueOnce([...items, ...records]);
  render();
  await vi.advanceTimersByTimeAsync(250);
  try {
    for (const language of ["en", "es"] as const) {
      await loadLocale(language);
      const view = render();
      const labels = language === "en"
        ? ["Generic Fantasy", "Everyone", "GM only", "Selected players", "Owners of selected characters", "Whisper"]
        : ["Fantasía genérica", "Todos", "Solo DJ", "Jugadores seleccionados", "Propietarios de los personajes seleccionados", "Susurro"];
      for (const label of [...labels, "D&amp;D 5.5e SRD", "Moonlight II", "Archived Rules"]) expect(view.html).toContain(label + " · ");
      expect(view.html).not.toMatch(/generic-fantasy|dnd-5e-srd|moon-rules|archived_rules|specific players|gm only/);
      view.buttons[2]!();
      expect(onOpenResult).toHaveBeenCalledWith(items[2]);
    }
  } finally { await loadLocale("en"); }
});

it("drops stale snippets and clicks immediately while a new revision replaces a paginated search", async () => {
  const { render, request, onOpenResult } = search();
  let finish!: (page: CampaignSearchResult[]) => void;
  request.mockResolvedValueOnce(Array.from({ length: campaignSearchPageSize }, (_, i) => result("Old clue " + i)))
    .mockImplementationOnce(() => new Promise<CampaignSearchResult[]>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([result("Current clue")]);
  render();
  await vi.advanceTimersByTimeAsync(250);
  const loaded = render();
  expect(loaded.html).toContain("Old clue 0");
  loaded.buttons.at(-1)!();
  expect(render().html).toContain("Old clue 0");
  const next = render(2);
  expect(next.html).toContain("Searching");
  expect(next.html).not.toContain("Old clue");
  expect(next.buttons).toHaveLength(0);
  loaded.buttons[0]!();
  expect(onOpenResult).not.toHaveBeenCalled();
  finish([result("Late clue")]);
  await vi.advanceTimersByTimeAsync(250);
  const replacement = render(2);
  expect(replacement.html).toContain("Current clue");
  expect(replacement.html).not.toMatch(/Old clue|Late clue/);
  replacement.buttons[0]!();
  expect(onOpenResult).toHaveBeenCalledWith(result("Current clue"));
});

it("keeps results for equivalent queries and hides the old page throughout a replacement or failure", async () => {
  const { render, request } = search();
  request.mockResolvedValueOnce([result("Private clue")]).mockRejectedValueOnce(new Error("Search unavailable"));
  render();
  await vi.advanceTimersByTimeAsync(250);
  render().query("  watch  ");
  const equivalent = render();
  expect(equivalent.html).toContain("Private clue");
  await vi.advanceTimersByTimeAsync(250);
  expect(request).toHaveBeenCalledTimes(1);
  equivalent.query("harbor");
  expect(render().html).not.toContain("Private clue");
  await vi.advanceTimersByTimeAsync(250);
  const failed = render();
  expect(failed.html).toContain("Search unavailable");
  expect(failed.buttons).toHaveLength(0);
  failed.query("");
  expect(render().html).not.toContain("Search unavailable");
});
