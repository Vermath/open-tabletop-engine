import "./character-art.css";
import type { Actor, MapAsset } from "@open-tabletop/core";
import { ImagePlus, Paintbrush, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Portrait, actorIdentityLabel, actorPortraitImage } from "./actor-identity.js";
import type { AiSignIn } from "./ai-sign-in.js";
import { apiActorArt, apiGet, apiPost, assetThumbnailUrl } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage } from "./sheet-format.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

const pictureTypes = "image/png,image/jpeg,image/webp,image/gif";
const largestFile = 20 * 1024 * 1024;

export interface CharacterArtContext {
  /** Painting spends the table's OpenAI account, so it stays with the people who may use the AI. */
  canPaint: boolean;
  assets: readonly MapAsset[];
  aiSignIn: Pick<AiSignIn, "handle">;
  begin(): WorkspaceBoundRequest;
  finish(request: WorkspaceBoundRequest): void;
  isCurrent(request: WorkspaceBoundRequest): boolean;
  reload(campaignId: string): Promise<unknown>;
  announce(message: string): void;
}

export interface CharacterLook {
  name: string;
  /** What is already known, such as "Orc Fighter, Soldier". */
  facts: string;
}

type Picture = { file: File; src: string } | { assetId: string; src: string };

export interface CharacterArtwork {
  src?: string;
  painting: boolean;
  saving: boolean;
  error: string;
  description: string;
  describe(text: string): void;
  choose(file: File): void;
  paint(look: CharacterLook): void;
  clear(): void;
  /** Puts the picture on this character: now, or as soon as it is painted. */
  give(actor: Actor): void;
}

export function characterArtPrompt({ name, facts }: CharacterLook, description: string): string {
  return [
    `Character portrait of ${name || "an adventurer"}${facts ? `, ${facts}` : ""}.`,
    description.trim(),
    "One person, head and shoulders, facing the viewer, centered so it reads well cropped to a circle. Painted fantasy illustration, plain dark backdrop, no text, frame or border.",
  ].filter(Boolean).join(" ");
}

async function paintPicture(request: WorkspaceBoundRequest, look: CharacterLook, description: string) {
  const { campaignId, controller: { signal } } = request;
  const made = await apiPost<{ assetId?: string; proposalStatus?: string; message?: string }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/ai/generate-token-asset`, {
    prompt: characterArtPrompt(look, description), name: t("{0} portrait", look.name || t("Character")).slice(0, 160),
    size: "1024x1024", quality: "medium", outputFormat: "png", approvalMode: "auto",
    ...(request.campaignUpdatedAt ? { expectedUpdatedAt: request.campaignUpdatedAt } : {}),
  }, { signal, idempotencyKey: `character-art:${browserUuid()}` });
  if (!made.assetId) throw new Error(made.message ?? t("The painter didn’t return a picture. Try again."));
  if (made.proposalStatus !== "applied") throw new Error(t("The picture is waiting for approval in AI Studio."));
  const assets = await apiGet<MapAsset[]>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/assets`, { signal });
  const asset = assets.find((item) => item.id === made.assetId);
  if (!asset) throw new Error(t("The picture was painted but can’t be shown. Look for it in the asset library."));
  return { assetId: asset.id, src: assetThumbnailUrl(asset) };
}

/** Holds one picture for one character. In the creator the picture often exists before the character does. */
export function useCharacterArt(context: CharacterArtContext | undefined): CharacterArtwork {
  const latest = useRef(context);
  latest.current = context;
  const [picture, setPicture] = useState<Picture>();
  const [painting, setPainting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [description, setDescription] = useState("");
  const chosen = useRef<Picture | undefined>(undefined);
  const wearer = useRef<Actor | undefined>(undefined);
  const brush = useRef<WorkspaceBoundRequest | undefined>(undefined);

  function show(next?: Picture) {
    if (chosen.current && "file" in chosen.current) URL.revokeObjectURL(chosen.current.src);
    chosen.current = next;
    setPicture(next);
  }

  function stopPainting() {
    brush.current?.controller.abort();
    brush.current = undefined;
    setPainting(false);
  }

  // Closing the creator without a character ends the painting. With one, it carries on and lands on the sheet.
  useEffect(() => () => {
    if (!wearer.current) brush.current?.controller.abort();
    if (chosen.current && "file" in chosen.current) URL.revokeObjectURL(chosen.current.src);
  }, []);

  async function save(actor: Actor, wanted: Picture) {
    const table = latest.current;
    if (!table) return;
    const request = table.begin();
    setSaving(true);
    setError("");
    try {
      await apiActorArt(actor.id, "file" in wanted ? wanted.file : wanted.assetId, { idempotencyKey: `actor-art:${browserUuid()}`, signal: request.controller.signal });
      if (!table.isCurrent(request)) return;
      table.announce(t("{0} has a new picture", actor.name));
      await table.reload(request.campaignId).catch(() => undefined);
    } catch (reason) {
      if (!table.isCurrent(request)) return;
      setError(errorMessage(reason));
      table.announce(t("{0}’s picture wasn’t saved. Try again from the character sheet.", actor.name));
    } finally {
      table.finish(request);
      setSaving(false);
    }
  }

  async function paint(look: CharacterLook) {
    const table = latest.current;
    if (!table?.canPaint || brush.current) return;
    const request = table.begin();
    brush.current = request;
    setPainting(true);
    setError("");
    try {
      const painted = await paintPicture(request, look, description);
      if (!table.isCurrent(request)) return;
      show(painted);
      if (wearer.current) void save(wearer.current, painted);
    } catch (reason) {
      if (!table.isCurrent(request)) return;
      if (table.aiSignIn.handle(reason, () => void paint(look))) table.announce(t("Sign in to OpenAI to continue"));
      else {
        setError(errorMessage(reason));
        if (wearer.current) table.announce(t("{0}’s picture wasn’t painted. Try again from the character sheet.", wearer.current.name));
      }
    } finally {
      table.finish(request);
      if (brush.current === request) {
        brush.current = undefined;
        setPainting(false);
      }
    }
  }

  return {
    src: picture?.src, painting, saving, error, description, describe: setDescription,
    choose(file) {
      if (!pictureTypes.split(",").includes(file.type)) return setError(t("Choose a PNG, JPEG, WebP or GIF picture."));
      if (file.size > largestFile) return setError(t("Choose a picture smaller than 20 MB."));
      stopPainting();
      setError("");
      const next = { file, src: URL.createObjectURL(file) };
      show(next);
      if (wearer.current) void save(wearer.current, next);
    },
    paint: (look) => void paint(look),
    clear() {
      stopPainting();
      setError("");
      show();
    },
    give(actor) {
      wearer.current = actor;
      if (chosen.current && !brush.current) void save(actor, chosen.current);
    },
  };
}

export function CharacterArtPicker({ art, look, src, canPaint, onRemove }: {
  art: CharacterArtwork;
  look: CharacterLook;
  /** The picture the character has now, until a new one is chosen. */
  src?: string;
  canPaint: boolean;
  onRemove?(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const shown = art.src ?? src;
  const busy = art.painting || art.saving;
  return <div className="character-art" aria-busy={busy}>
    <div className="character-art-frame" data-painting={art.painting || undefined}>
      <Portrait name={look.name || t("Character")} src={shown} />
    </div>
    <div className="character-art-choices">
      <div className="character-art-actions">
        <button type="button" className="ghost-button" disabled={art.saving} onClick={() => input.current?.click()}>
          <ImagePlus size={16} aria-hidden="true" /> {shown ? t("Use another picture") : t("Use your own picture")}
        </button>
        <input ref={input} type="file" accept={pictureTypes} hidden aria-label={t("Character picture")} onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) art.choose(file);
        }} />
        {onRemove && shown && <button type="button" className="ghost-button" disabled={busy} onClick={onRemove}>
          <Trash2 size={16} aria-hidden="true" /> {t("Remove picture")}
        </button>}
      </div>
      {canPaint && <div className="character-art-paint">
        <label>
          <span>{t("Or describe them")}</span>
          <textarea rows={2} maxLength={1000} value={art.description} placeholder={t("Silver braids, a broken nose, a green travelling cloak")}
            onChange={(event) => art.describe(event.target.value)} />
        </label>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => art.paint(look)}>
          {art.painting ? <RefreshCw className="spin" size={16} aria-hidden="true" /> : <Paintbrush size={16} aria-hidden="true" />}
          {art.painting ? t("Painting…") : shown ? t("Paint another") : t("Paint a portrait")}
        </button>
      </div>}
      {busy ? <p className="character-art-note" role="status">{art.painting ? t("This takes about a minute. You can keep going.") : t("Saving the picture…")}</p>
        : <p className="character-art-note">{t("Shown on the sheet and on the map token.")}</p>}
      {art.error && <p className="creator-error" role="alert">{art.error}</p>}
    </div>
  </div>;
}

/** Changes the picture of a character who is already at the table. */
export function CharacterArtDialog({ context, actor, onClose }: { context: CharacterArtContext; actor: Actor; onClose(): void }) {
  const art = useCharacterArt(context);
  // Whatever is chosen here goes straight onto the character. Named once: a saved picture changes the
  // character, and naming them again would save it again.
  const dress = useRef(() => art.give(actor));
  useEffect(() => dress.current(), []);
  const close = useCallback(() => onClose(), [onClose]);
  const dialog = useModalAccessibility<HTMLDivElement>(close);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState("");

  async function remove() {
    const request = context.begin();
    setRemoving(true);
    setProblem("");
    try {
      await apiActorArt(actor.id, null, { idempotencyKey: `actor-art:${browserUuid()}`, signal: request.controller.signal });
      art.clear();
      if (context.isCurrent(request)) await context.reload(request.campaignId).catch(() => undefined);
    } catch (reason) {
      if (context.isCurrent(request)) setProblem(errorMessage(reason));
    } finally {
      context.finish(request);
      setRemoving(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={dialog} className="modal-dialog character-art-dialog" role="dialog" aria-modal="true" aria-labelledby="character-art-title" tabIndex={-1}>
      <header>
        <h2 id="character-art-title">{t("{0}’s picture", actor.name)}</h2>
        <button type="button" className="icon-button" aria-label={t("Close")} onClick={close}><X size={18} aria-hidden="true" /></button>
      </header>
      <CharacterArtPicker art={art} look={{ name: actor.name, facts: actorFacts(actor) }} src={actorPortraitImage(actor, undefined, context.assets)?.src}
        canPaint={context.canPaint} onRemove={actor.imageAssetId && !removing ? () => void remove() : undefined} />
      {problem && <p className="creator-error" role="alert">{problem}</p>}
      <footer><button type="button" className="primary-button" onClick={close}>{t("Done")}</button></footer>
    </div>
  </div>;
}

function actorFacts(actor: Actor): string {
  const { species, class: job, background } = actor.data;
  const known = [species, job, background].filter((fact): fact is string => typeof fact === "string" && Boolean(fact));
  return known.length ? known.join(", ") : actorIdentityLabel(actor, actor.type === "monster" || actor.type === "npc");
}
