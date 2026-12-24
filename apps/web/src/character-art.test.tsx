import type { Actor, MapAsset } from "@open-tabletop/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { characterArtPrompt, useCharacterArt } from "./character-art.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

// Retain the hook state between renders, as the open application does.
const hooks = vi.hoisted(() => ({ index: 0, values: [] as unknown[], leave: undefined as (() => void) | undefined }));
vi.mock("react", async () => {
  const useRef = (current: unknown) => hooks.values[hooks.index++] ??= { current };
  function useState(initial: unknown) {
    const slot = useRef(initial) as { current: unknown };
    return [slot.current, (value: unknown) => { slot.current = value; }];
  }
  const useEffect = (effect: () => () => void) => { hooks.leave ??= effect(); };
  return { ...await vi.importActual<typeof import("react")>("react"), useState, useRef, useEffect };
});

const mira = { id: "act_mira", campaignId: "camp", name: "Mira", data: {} } as unknown as Actor;
const look = { name: "Mira", facts: "Elf Ranger, Guide" };
const asset = { id: "asset_new", campaignId: "camp", url: "blob:painted", mimeType: "image/png" } as MapAsset;
const picture = (type = "image/png", size = 10) => Object.defineProperty(new File(["x"], "mira.png", { type }), "size", { value: size });

function easel({ canPaint = true } = {}) {
  const announce = vi.fn(), reload = vi.fn(async () => undefined);
  const handle = vi.fn<(error: unknown, resume: () => void) => boolean>(() => false);
  const open = new Set<WorkspaceBoundRequest>();
  const context = {
    canPaint, assets: [], announce, reload, aiSignIn: { handle },
    begin: () => { const request = { campaignId: "camp", userId: "gm", campaignUpdatedAt: "1", controller: new AbortController() }; open.add(request); return request; },
    finish: (request: WorkspaceBoundRequest) => { open.delete(request); }, isCurrent: (request: WorkspaceBoundRequest) => !request.controller.signal.aborted,
  };
  const render = () => { hooks.index = 0; return useCharacterArt(context); };
  render();
  return { render, announce, reload, handle, open };
}

const save = vi.spyOn(api, "apiActorArt");
const post = vi.spyOn(api, "apiPost");
beforeEach(() => {
  hooks.values = [];
  hooks.leave = undefined;
  save.mockReset().mockResolvedValue({ actor: mira, tokenCount: 1 });
  post.mockReset().mockResolvedValue({ assetId: asset.id, proposalStatus: "applied" });
  vi.spyOn(api, "apiGet").mockResolvedValue([asset]);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:file", revokeObjectURL: vi.fn() }));
});
afterEach(() => { vi.unstubAllGlobals(); });

it("shows a chosen picture at once and uploads it when the character exists", async () => {
  const table = easel();
  const file = picture();
  table.render().choose(file);
  expect(table.render()).toMatchObject({ src: "blob:file", error: "" });
  expect(save).not.toHaveBeenCalled();
  table.render().give(mira);
  await vi.waitFor(() => expect(table.announce).toHaveBeenCalledWith("Mira has a new picture"));
  expect(save).toHaveBeenCalledExactlyOnceWith("act_mira", file, expect.objectContaining({ idempotencyKey: expect.any(String) }));
  expect(table.reload).toHaveBeenCalledOnce();
  expect(table.open.size).toBe(0);
});

it("paints from the character's details, before the character exists", async () => {
  const table = easel();
  table.render().describe("Silver braids");
  table.render().paint(look);
  expect(table.render().painting).toBe(true);
  table.render().paint(look);
  await vi.waitFor(() => expect(table.render().src).toBe("blob:painted"));
  expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/campaigns/camp/ai/generate-token-asset", expect.objectContaining({
    approvalMode: "auto", expectedUpdatedAt: "1", prompt: expect.stringMatching(/Mira, Elf Ranger, Guide\. Silver braids/),
  }), expect.anything());
  table.render().give(mira);
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith("act_mira", "asset_new", expect.anything()));
});

it("finishes a painting after the creator has closed, and puts it on the character", async () => {
  const table = easel();
  let finish!: (value: unknown) => void;
  post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  table.render().paint(look);
  table.render().give(mira);
  hooks.leave!();
  expect(save).not.toHaveBeenCalled();
  finish({ assetId: asset.id, proposalStatus: "applied" });
  await vi.waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith("act_mira", "asset_new", expect.anything()));
});

it("stops painting when the creator closes without a character, or a file is chosen instead", async () => {
  for (const stop of ["leave", "file"]) {
    hooks.values = [];
    hooks.leave = undefined;
    const table = easel();
    post.mockReturnValueOnce(new Promise(() => undefined));
    table.render().paint(look);
    const [request] = table.open;
    if (stop === "leave") hooks.leave!();
    else table.render().choose(picture());
    expect(request!.controller.signal.aborted).toBe(true);
  }
});

it("offers the sign-in, then paints again", async () => {
  const table = easel();
  post.mockRejectedValueOnce(new Error("Sign in first"));
  table.handle.mockReturnValueOnce(true);
  table.render().paint(look);
  await vi.waitFor(() => expect(table.render().painting).toBe(false));
  expect(table.render().error).toBe("");
  table.handle.mock.calls[0]![1]();
  await vi.waitFor(() => expect(table.render().src).toBe("blob:painted"));
});

it("keeps the picture and says what went wrong when it can't be saved or painted", async () => {
  const table = easel();
  save.mockRejectedValueOnce(new Error("That picture could not be read."));
  table.render().choose(picture());
  table.render().give(mira);
  await vi.waitFor(() => expect(table.render().error).toBe("That picture could not be read."));
  expect(table.render().src).toBe("blob:file");
  expect(table.announce).toHaveBeenCalledWith("Mira’s picture wasn’t saved. Try again from the character sheet.");
  post.mockResolvedValueOnce({ proposalStatus: "pending", assetId: "asset_new" });
  table.render().paint(look);
  await vi.waitFor(() => expect(table.render().error).toBe("The picture is waiting for approval in AI Studio."));
});

it("refuses files that aren't pictures and painting without permission", () => {
  const table = easel({ canPaint: false });
  table.render().choose(picture("application/pdf"));
  expect(table.render().error).toMatch(/PNG, JPEG/);
  table.render().choose(picture("image/png", 21 * 1024 * 1024));
  expect(table.render().error).toMatch(/20 MB/);
  table.render().paint(look);
  expect(post).not.toHaveBeenCalled();
});

it("still describes someone when nothing is filled in", () => {
  expect(characterArtPrompt({ name: "", facts: "" }, " ")).toMatch(/^Character portrait of an adventurer\. One person/);
});
