import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SceneCurtain, sceneChanged } from "./scene-curtain.js";

describe("scene curtain", () => {
  it("drops only when the same seat moves to another map", () => {
    const now = { scope: "camp:ana", sceneId: "vault" };
    expect(sceneChanged(undefined, now)).toBe(false);
    expect(sceneChanged(now, now)).toBe(false);
    expect(sceneChanged({ ...now, sceneId: "road" }, now)).toBe(true);
    expect(sceneChanged({ scope: "camp:gm", sceneId: "road" }, now)).toBe(false);
  });

  it("announces politely and shows nothing when the table first opens", () => {
    expect(renderToStaticMarkup(<SceneCurtain scope="camp:ana" scene={{ id: "vault", name: "The Ember Vault" }} />))
      .toBe('<div class="scene-curtain-place" aria-live="polite"></div>');
  });
});
