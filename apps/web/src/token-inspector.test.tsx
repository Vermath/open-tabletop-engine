import type { Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { tokenInputPatch, TokenInspectorField } from "./token-inspector-field.js";
import { checkInspectorEdit } from "./token-inspector-state.js";
import { storeTokenNotes, TokenNotesEditor, tokenNotesKey, validTokenNotes } from "./token-notes-editor.js";
import { keepSavedDraft } from "./use-device-draft.js";

const token = { id: "pawn", sceneId: "map", createdAt: "issued", updatedAt: "revision",
  name: "Rook", x: 12, y: 8, width: 50, height: 50, rotation: 0, notes: "The drawbridge is down." } as Token;
const seat = { id: "membership", user: { id: "user" }, userId: "user", role: "gm", active: true,
  campaignId: "campaign", createdAt: "issued", updatedAt: "granted", permissions: ["token.read", "token.update"] } as CampaignMemberInfo;

describe("token inspector", () => {
  it("follows shared values with no write on an unchanged blur or empty input", () => {
    for (const field of ["name", "x", "y", "width", "height", "rotation", "elevation"] as const) {
      expect(tokenInputPatch(field, String(token[field] ?? 0), token)).toBeUndefined();
      for (const text of ["", "  "]) expect(() => tokenInputPatch(field, text, token)).toThrow();
      if (field !== "name") expect(() => tokenInputPatch(field, "Infinity", token)).toThrow();
      const html = renderToStaticMarkup(<TokenInspectorField token={token} field={field} update={vi.fn()} canEdit />);
      expect(html).toContain(`aria-label="Token ${field === "name" ? "inspector name" : field}"`);
    }
    expect(tokenInputPatch("name", " Rook 2 ", token)).toEqual({ name: "Rook 2" });
    expect(tokenInputPatch("width", "61", token)).toEqual({ width: 61, height: 50 });
    expect(() => tokenInputPatch("height", "-1", token)).toThrow("size");
    const next = { ...token, x: 30 };
    expect(checkInspectorEdit(token, next, { name: "Bishop" })).toBe(next);
    expect(() => checkInspectorEdit(token, next, { height: 70 })).toThrow("changed");
    expect(() => checkInspectorEdit(token, undefined, { height: 70 })).toThrow("available");
  });

  it("uses one authorized seat and token incarnation for local writing", () => {
    const key = tokenNotesKey(seat, token);
    expect(key).toBeTruthy();
    for (const other of [{ active: false }, { permissions: ["token.read"] as const }, { userId: "someone" }])
      expect(tokenNotesKey({ ...seat, ...other } as CampaignMemberInfo, token)).toBeUndefined();
    for (const change of [{ id: "new" }, { campaignId: "other" }, { updatedAt: "changed" }])
      expect(tokenNotesKey({ ...seat, ...change }, token)).not.toBe(key);
    for (const change of [{ id: "other" }, { sceneId: "other" }, { createdAt: "later" }])
      expect(tokenNotesKey(seat, { ...token, ...change })).not.toBe(key);
    expect(tokenNotesKey(seat, { ...token, updatedAt: "moved" })).toBe(key);
  });

  it("keeps local text separate from the incoming shared copy, including clears and large pastes", () => {
    for (const text of ["", "new", "📝".repeat(10_000)]) {
      const draft = { revision: token.updatedAt, text, original: token.notes };
      expect(storeTokenNotes(draft)).toEqual({ revision: token.updatedAt, text });
      expect(validTokenNotes(storeTokenNotes(draft))).toBe(true);
      expect(validTokenNotes(draft)).toBe(false);
    }
    const oversize = { text: "x".repeat(20_001), revision: "one" };
    expect(validTokenNotes(oversize)).toBe(false);
    expect(storeTokenNotes(oversize)).toBe(keepSavedDraft);
    const html = renderToStaticMarkup(<TokenNotesEditor token={token} canEdit={false} demo={false} update={vi.fn()} />);
    expect(html).toContain("Anyone who can see the token");
    expect(html).toContain(token.notes);
    expect(html).not.toContain("Save token notes");
  });
});
