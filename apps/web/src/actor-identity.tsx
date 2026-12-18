import type { Actor, MapAsset, Token } from "@open-tabletop/core";
import { assetThumbnailUrl } from "./api.js";
import { stringValue } from "./sheet-format.js";

/** The portrait is cosmetic. The nearby heading carries the accessible name. */
export function ActorPortrait({ actor, token, assets }: {
  actor: Actor;
  token?: Pick<Token, "actorId" | "imageAssetId">;
  assets: readonly MapAsset[];
}) {
  const portrait = (id?: string) => id && assets.find((asset) => asset.id === id && asset.campaignId === actor.campaignId &&
    asset.lifecycle?.status !== "deleted" && asset.mimeType.startsWith("image/"));
  const art = portrait(actor.imageAssetId) || (token?.actorId === actor.id && portrait(token.imageAssetId));
  const src = art && assetThumbnailUrl(art);
  const words = actor.name.trim().split(/\s+/);
  const first = Array.from(words[0] ?? "");
  const initials = (words.length > 1
    ? [first[0], Array.from(words.at(-1) ?? "")[0]]
    : first.slice(0, 2)).join("").toLocaleUpperCase();
  return <span aria-hidden="true" className="actor-portrait">
    <span>{initials || "✦"}</span>
    {src && <img key={src} src={src} alt="" width="54" height="54" draggable={false} decoding="async" referrerPolicy="no-referrer"
      onError={(event) => { event.currentTarget.hidden = true; }} />}
  </span>;
}

export function actorIdentityLabel(actor: Actor, adversary: boolean) {
  const characterClass = stringValue(actor.data.class);
  const level = typeof actor.data.level === "number" && Number.isSafeInteger(actor.data.level) && actor.data.level > 0
    ? "Level " + actor.data.level : "";
  const type = adversary ? "NPC" : "Character";
  return [adversary || !characterClass ? type : "", level, characterClass].filter(Boolean).join(" · ");
}
