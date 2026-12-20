import type { ClipboardEvent, DragEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { boardDropEvents } from "./board-drop.js";
import { boardImageFile } from "./board-image-import.js";
import { scenePinMime } from "./scene-pin-drag.js";
import { tokenDropMime } from "./token-drag.js";

const file = new File(["bytes"], "thing.png", { type: "image/png" });

function fixture(enabled: boolean) {
  const point = vi.fn(() => ({ x: 12, y: 24 }));
  const images = vi.fn(), token = vi.fn(), pin = vi.fn();
  const events = boardDropEvents({ enabled, active: false, setActive: vi.fn(), point, contains: () => false, images, token, pin });
  const data = { files: [file], types: ["Files"], getData: vi.fn() };
  const drag = { dataTransfer: data, preventDefault: vi.fn(), clientX: 6, clientY: 12 } as unknown as DragEvent<HTMLDivElement>;
  const paste = (target: unknown) => ({ clipboardData: data, target, preventDefault: vi.fn() }) as unknown as ClipboardEvent<HTMLDivElement>;
  return { events, images, token, pin, data, point, drag, paste };
}

describe("board file review", () => {
  it("retains image bytes and uses common filename extensions for blank file types", async () => {
    const file = boardImageFile([new File(["data"], "ocean.JPG", { lastModified: 42 })]);
    expect(file.type).toBe("image/jpeg");
    expect(file.lastModified).toBe(42);
    expect(await file.text()).toBe("data");
    expect(() => boardImageFile([file, file])).toThrow("one image");
    expect(() => boardImageFile([new File([], "huge.png")])).toThrow("empty");
    expect(() => boardImageFile([new File(["music"], "song.png", { type: "audio/mpeg" })])).toThrow("PNG");
  });

  it("suppresses file navigation without sending bytes to disabled tools or the token handler", () => {
    const f = fixture(false);
    f.events.onDragOver(f.drag);
    f.events.onDrop(f.drag);
    f.events.onPaste(f.paste({}));
    expect(f.drag.preventDefault).toHaveBeenCalledTimes(2);
    expect(f.point).not.toHaveBeenCalled();
    expect(f.images).not.toHaveBeenCalled();
    expect(f.token).not.toHaveBeenCalled();
  });

  it("requests review at the true scene point and treats paste separately from drag", () => {
    const f = fixture(true);
    f.events.onDragOver(f.drag);
    expect(f.images).not.toHaveBeenCalled();
    f.events.onDrop(f.drag);
    expect(f.point).toHaveBeenCalledWith(6, 12);
    expect(f.images).toHaveBeenCalledWith([file], { x: 12, y: 24 });
    expect(f.token).not.toHaveBeenCalled();
    for (const target of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { isContentEditable: true }]) f.events.onPaste(f.paste(target));
    expect(f.images).toHaveBeenCalledOnce();
    f.events.onPaste(f.paste({ tagName: "DIV" }));
    expect(f.images).toHaveBeenLastCalledWith([file]);
    const textOnly = f.paste({});
    f.data.files = [];
    f.events.onPaste(textOnly);
    expect(textOnly.preventDefault).not.toHaveBeenCalled();
  });

  it("continues to handle library and pin drags without opening a file preview", () => {
    const f = fixture(true);
    f.data.types = [scenePinMime];
    f.data.files = [];
    f.data.getData.mockReturnValueOnce(JSON.stringify({ targetType: "journal", targetId: "entry" }));
    f.events.onDrop(f.drag);
    expect(f.pin).toHaveBeenCalledOnce();
    f.data.types = [tokenDropMime];
    f.data.getData.mockReturnValueOnce(JSON.stringify({ type: "asset", id: "thing", name: "Rock" }));
    f.events.onDrop(f.drag);
    expect(f.token).toHaveBeenCalledOnce();
    expect(f.images).not.toHaveBeenCalled();
  });
});
