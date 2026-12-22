import type { Actor, MapAsset, Token } from "@open-tabletop/core";
import type { CSSProperties } from "react";
import { assetThumbnailUrl } from "./api.js";
import { stringValue } from "./sheet-format.js";
import { t } from "./i18n.js";

type PortraitToken = Pick<Token, "actorId" | "imageAssetId">;
type Portraits = readonly MapAsset[] | ReadonlyMap<string, MapAsset>;

/** Match the portrait used on the sheet, drag preview, roster and initiative tracker. */
export function actorPortraitImage(actor: Actor | undefined, token: PortraitToken | undefined, assets: Portraits) {
  if (!actor) return;
  const campaignId = actor.campaignId;
  function portrait(id?: string) {
    if (!id) return;
    const asset = "get" in assets ? assets.get(id) : assets.find((item) => item.id === id);
    if (asset && asset.campaignId === campaignId && asset.lifecycle?.status !== "deleted" && asset.mimeType.startsWith("image/")) return asset;
  }
  const art = portrait(actor.imageAssetId) ?? (token?.actorId === actor.id ? portrait(token.imageAssetId) : undefined);
  if (art) return { src: assetThumbnailUrl(art), assetId: art.id };
}

/** The portrait is cosmetic. The nearby heading carries the accessible name. */
export function ActorPortrait({ actor, token, assets }: {
  actor: Actor;
  token?: PortraitToken;
  assets: Portraits;
}) {
  return <Portrait name={actor.name} src={actorPortraitImage(actor, token, assets)?.src} />;
}

export function Portrait({ name, src, compact, adversary, health }: {
  name: string;
  src?: string;
  compact?: boolean;
  adversary?: boolean;
  health?: number;
}) {
  const words = name.trim().split(/\s+/);
  const first = Array.from(words[0] ?? "");
  const initials = (words.length > 1
    ? [first[0], Array.from(words.at(-1) ?? "")[0]]
    : first.slice(0, 2)).join("").toLocaleUpperCase();
  const size = compact ? 32 : 54;
  return <span aria-hidden="true" className={compact ? "party-avatar" + (adversary ? " adversary-avatar" : "") : "actor-portrait"}>
    <span>{initials || "✦"}</span>
    {src && <img key={src} src={src} alt="" width={size} height={size} draggable={false} loading={compact ? "lazy" : undefined} decoding="async" referrerPolicy="no-referrer"
      onError={(event) => { event.currentTarget.hidden = true; }} />}
    {health !== undefined && <span className="party-health" data-low={health <= .25 || undefined}
      style={{ "--health": health * 100 + "%" } as CSSProperties} />}
  </span>;
}

export function actorIdentityLabel(actor: Actor, adversary: boolean) {
  const characterClass = stringValue(actor.data.class);
  const level = typeof actor.data.level === "number" && Number.isSafeInteger(actor.data.level) && actor.data.level > 0
    ? t("Level {0}", String(actor.data.level)) : "";
  const type = adversary ? t("NPC") : t("Character");
  return [adversary || !characterClass ? type : "", level, characterClass].filter(Boolean).join(" · ");
}
