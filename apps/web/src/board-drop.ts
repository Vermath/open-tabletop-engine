import type { VisionPoint } from "@open-tabletop/core";
import type { ClipboardEvent, DragEvent } from "react";
import { isEditableShortcutTarget } from "./board-keyboard.js";
import type { BoardImages } from "./board-image-import.js";
import { readPinDrag, scenePinMime, type PinTarget } from "./scene-pin-drag.js";
import { hasTokenDropData, readTokenDropData, type TokenDropPayload } from "./token-drag.js";

interface DropOptions {
  enabled: boolean;
  active: boolean;
  setActive(active: boolean): void;
  point(clientX: number, clientY: number): VisionPoint | undefined;
  contains(clientX: number, clientY: number): boolean;
  pin?(target: PinTarget, point: VisionPoint): void;
  images?: BoardImages;
  token?(payload: TokenDropPayload, point: VisionPoint): void;
}

/** Browsers expose file types during a drag and bytes only on drop.
 * Never open the file as a page, even on an inactive or read-only board. */
export function boardDropEvents(options: DropOptions) {
  function hover(event: DragEvent<HTMLDivElement>) {
    const transfer = event.dataTransfer;
    if (transfer.types.includes("Files")) {
      event.preventDefault();
      transfer.dropEffect = options.enabled && options.images ? "copy" : "none";
      if (transfer.dropEffect === "copy" && !options.active) options.setActive(true);
      return;
    }
    if (options.pin && transfer.types.includes(scenePinMime)) {
      event.preventDefault();
      transfer.dropEffect = "copy";
      return;
    }
    if (!options.enabled || !options.token || !hasTokenDropData(transfer)) return;
    event.preventDefault();
    transfer.dropEffect = "copy";
    if (!options.active) options.setActive(true);
  }
  return {
    onDragEnter: hover,
    onDragOver: hover,
    onDragLeave(event: DragEvent<HTMLDivElement>) {
      if (!options.contains(event.clientX, event.clientY)) options.setActive(false);
    },
    onPaste(event: ClipboardEvent<HTMLDivElement>) {
      if (event.defaultPrevented || !options.enabled || !options.images || isEditableShortcutTarget(event.target)) return;
      const files = event.clipboardData.files;
      if (!files.length) return;
      event.preventDefault();
      options.images(files);
    },
    onDrop(event: DragEvent<HTMLDivElement>) {
      options.setActive(false);
      const transfer = event.dataTransfer;
      if (transfer.files?.length || transfer.types.includes("Files")) {
        event.preventDefault();
        if (!options.enabled || !options.images) return;
        const point = options.point(event.clientX, event.clientY);
        if (point && transfer.files.length) options.images(transfer.files, point);
        return;
      }
      const target = options.pin && readPinDrag(transfer);
      if (target) {
        event.preventDefault();
        const point = options.point(event.clientX, event.clientY);
        if (point) options.pin?.(target, point);
        return;
      }
      if (!options.enabled || !options.token) return;
      const payload = readTokenDropData(transfer);
      if (!payload) return;
      const point = options.point(event.clientX, event.clientY);
      if (!point) return;
      event.preventDefault();
      options.token(payload, point);
    }
  };
}
