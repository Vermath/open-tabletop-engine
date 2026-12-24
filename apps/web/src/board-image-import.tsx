import type { MapAsset, Scene, VisionPoint } from "@open-tabletop/core";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ArtPlacement } from "./board-art.js";
import { errorMessage } from "./sheet-format.js";

const BoardImageDialog = lazy(async () => ({ default: (await import("./board-image-dialog.js")).BoardImageDialog }));

const imageTypes = {
  png: "image/png", gif: "image/gif", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml"
};
export const accept = [...new Set(Object.values(imageTypes))].join(",");
export type BoardImages = (files?: ArrayLike<File>, center?: VisionPoint) => void;

export function boardImageFile(files: ArrayLike<File>): File {
  if (files.length !== 1) throw new Error("Choose one image at a time.");
  const file = files[0]!;
  if (!file.size) throw new Error("This file is empty. Choose another image.");
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const type = file.type && file.type !== "application/octet-stream"
    ? file.type : imageTypes[extension as keyof typeof imageTypes];
  if (!type || !Object.values(imageTypes).includes(type)) throw new Error("Choose a PNG, JPEG, GIF, WebP or SVG image.");
  return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

export type Purpose = "map" | "player" | "background" | "library";
interface ImportOptions {
  scene?: Scene;
  session: string;
  local: boolean;
  enabled: boolean;
  canPlace: boolean;
  canUpdateScene: boolean;
  save(file: File, background: boolean, defaults: { folder: string; tags: string }): Promise<MapAsset | undefined>;
  place(asset: MapAsset, count: number, placement: ArtPlacement): Promise<void>;
  runAction(label: string, commit: () => Promise<void>): Promise<void>;
  status(message: string): void;
}
export interface Pending {
  scope: string;
  center?: VisionPoint;
  file?: File;
  issue?: string;
}

export function useBoardImages(options: ImportOptions) {
  const { scene, enabled, session, canPlace, canUpdateScene, local, runAction, save, place, status } = options;
  const [pending, setPending] = useState<Pending>();
  const scope = enabled && scene ? JSON.stringify([session, scene.campaignId, scene.id, local, canPlace, canUpdateScene]) : "";
  useEffect(() => { setPending((current) => current?.scope === scope ? current : undefined); }, [scope]);
  const open: BoardImages = (files, center) => {
    if (!scope) return;
    try {
      setPending({ scope, center, file: files ? boardImageFile(files) : undefined });
    } catch (error) {
      setPending({ scope, center, issue: errorMessage(error) });
    }
  };
  const dialog = scope && scene && pending?.scope === scope ? (
    <Suspense fallback={null}><BoardImageDialog scene={scene} request={pending} local={local} canPlace={canPlace} canUpdateScene={canUpdateScene}
      choose={(files) => open(files, pending.center)}
      close={() => setPending(undefined)}
      confirm={(file, purpose, count, cells) => {
        setPending(undefined);
        const metadata = purpose === "player" ? { folder: "tokens", tags: "token" }
          : purpose === "map" ? { folder: "props", tags: "prop" }
          : purpose === "background" ? { folder: "maps", tags: "map" } : { folder: "images", tags: "" };
        // On a failed placement the image is already stored. Retry only the board command.
        void (async () => {
          const asset = await save(file, purpose === "background", metadata);
          if (asset && (purpose === "map" || purpose === "player")) {
            await runAction(`Place ${asset.name}`, () => place(asset, count, { layer: purpose, cells, center: pending.center }));
          }
        })().catch((error) => status(errorMessage(error)));
      }} /></Suspense>
  ) : null;
  return { open: scope ? open : undefined, dialog };
}
