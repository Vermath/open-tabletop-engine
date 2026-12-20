import type { Actor, MapAsset } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActorPortrait, Portrait, actorIdentityLabel, actorPortraitImage } from "./actor-identity.js";

const createdAt = "2026-06-01T00:00:00Z";
const actor: Actor = {
  id: "wizard", campaignId: "mist", systemId: "dnd-5e-srd", name: "Vela La Fern", type: "character",
  data: { class: "Wizard", level: 3 }, permissions: {}, imageAssetId: "art", createdAt, updatedAt: createdAt
};
const art: MapAsset = {
  id: "art", campaignId: actor.campaignId, name: "Portrait", mimeType: "image/png", sizeBytes: 2048,
  url: "blob:wizard", createdAt, updatedAt: createdAt
};
const token = { actorId: actor.id, imageAssetId: "token-art" };
const icon = { ...art, id: "token-art", url: "blob:staff" };

describe("character sheet identity", () => {
  it("uses permitted character art before the linked token, with a decorative initial fallback", () => {
    const html = renderToStaticMarkup(<ActorPortrait actor={actor} assets={[art, icon]} token={token} />);
    expect(html).toContain('src="blob:wizard"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('alt=""');
    expect(html).toContain(">VF<");
    expect(html).not.toContain("blob:staff");
    expect(renderToStaticMarkup(<ActorPortrait actor={actor} assets={[icon]} token={token} />)).toContain('src="blob:staff"');
  });

  it("skips unrelated tokens, foreign art, videos and deleted files", () => {
    for (const asset of [{ ...art, campaignId: "other" }, { ...art, mimeType: "video/webm" },
      { ...art, lifecycle: { status: "deleted" as const } }]) {
      const html = renderToStaticMarkup(<ActorPortrait actor={actor} assets={[asset, icon]} token={{ ...token, actorId: "other" }} />);
      expect(html).not.toContain("<img");
      expect(html).toContain(">VF<");
    }
  });

  it("looks up a compact portrait within the campaign and only renders the supplied health", () => {
    const index = new Map([[art.id, { ...art, campaignId: "other" }], [icon.id, icon]]);
    const portrait = actorPortraitImage(actor, token, index);
    expect(portrait).toEqual({ src: "blob:staff", assetId: icon.id });
    expect(actorPortraitImage(undefined, token, index)).toBeUndefined();
    expect(actorPortraitImage(actor, { ...token, actorId: "other" }, index)).toBeUndefined();
    const html = renderToStaticMarkup(<Portrait compact name={actor.name} src={portrait?.src} adversary />);
    expect(html).toContain('class="party-avatar adversary-avatar"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain(">VF<");
    expect(html).not.toMatch(/party-health|blob:wizard/);
    expect(renderToStaticMarkup(<Portrait compact name={actor.name} health={0} />)).toContain("--health:0%");
  });

  it("shows class and level only when defined, and keeps the NPC designation", () => {
    expect(actorIdentityLabel(actor, false)).toBe("Level 3 · Wizard");
    expect(actorIdentityLabel(actor, true)).toBe("NPC · Level 3 · Wizard");
    expect(actorIdentityLabel({ ...actor, data: {} }, false)).toBe("Character");
    expect(actorIdentityLabel({ ...actor, data: { level: -1 } }, true)).toBe("NPC");
    expect(renderToStaticMarkup(<ActorPortrait actor={{ ...actor, name: "Orion" }} assets={[]} />)).toContain(">OR<");
  });
});
