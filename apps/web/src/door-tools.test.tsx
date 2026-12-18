import { seedState, type DoorOffer, type DoorPrompt, type Token, type VisionSnapshot } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "./api.js";
import { doorChoice, reviewCommand, useDoorTools } from "./door-tools.js";
import { applySceneVision } from "./player-scene-visibility.js";

const state = seedState();
const scene = { ...state.scenes[0]!, width: 800, height: 600 };
const token = { ...state.tokens[0]!, x: 150, y: 275, name: "Scout", width: 50, height: 50 };
const offer: DoorOffer = {
  wallId: "oak", tokenId: token.id, tokenUpdatedAt: token.updatedAt, x: 200, y: 300,
  kind: "door", locked: false, access: "operate", open: false,
};
const active = "2999-01-01T01:00:00.000Z", past = "2020-01-01T01:00:00.000Z";
const prompt: DoorPrompt = {
  wallId: "oak", x: 200, y: 300, sceneId: scene.id, sceneName: "Gallery", sceneUpdatedAt: scene.updatedAt,
  id: "req", kind: "door", tokenName: token.name, playerName: "Sam <script>", locked: true, open: true, expiresAt: active,
};
const frame: VisionSnapshot = {
  sceneId: scene.id, sceneUpdatedAt: scene.updatedAt, userId: "owner", fogActive: false, polygons: [], doorOffers: [offer],
};

function View({ vision = frame, piece = token, readOnly }: { vision?: VisionSnapshot; piece?: Token; readOnly?: boolean }) {
  const { markers, button } = useDoorTools(scene, [piece], vision, readOnly ? undefined : async () => {});
  return <>{markers}{button}</>;
}

describe("current-seat door controls", () => {
  it("renders only server offers with the current token and map revisions", () => {
    const html = renderToStaticMarkup(<View />);
    expect(html).toContain("Open door");
    expect(html).toContain("Scout · East door");
    expect(html).toContain('left:25%;top:50%');
    expect(renderToStaticMarkup(<View readOnly />)).toBe("");
    for (const vision of [{ ...frame, sceneUpdatedAt: past }, { ...frame, sceneId: "other" }, { ...frame, doorOffers: [] }]) {
      expect(renderToStaticMarkup(<View vision={vision} />)).toBe("");
    }
    for (const piece of [{ ...token, locked: true }, { ...token, hidden: true }, { ...token, updatedAt: past }]) {
      expect(renderToStaticMarkup(<View piece={piece} />)).toBe("");
    }
    const snapshot = { scenes: [scene], tokens: [token], assets: [] } as unknown as Snapshot;
    const next = applySceneVision(snapshot, { ...frame, visibleTokens: [token] });
    expect(next.vision).toEqual(frame);
    expect(renderToStaticMarkup(<View vision={next.vision} />)).toEqual(html);
  });

  it("offers a plain language action and chooses among multiple doors without exposing a hidden handle", () => {
    const window: DoorOffer = { ...offer, wallId: "glass", open: true, kind: "window", x: 175, y: 275 };
    const locked = { ...offer, locked: true };
    const other = { ...offer, wallId: "secret", tokenId: "foreign", x: 400 };
    const html = renderToStaticMarkup(<View vision={{ ...frame, doorOffers: [window, locked, other] }} />);
    expect(html).toContain("Close window");
    expect(html).toContain('aria-label="Token and opening"');
    expect(html).toContain("North window");
    expect(html.match(/<option/g)).toHaveLength(2);
    expect(html.match(/class="door-marker"/g)).toHaveLength(1);
    expect(html).not.toMatch(/secret|foreign/);
    expect(doorChoice(window, Date.now()).interaction).toEqual({ action: "use", tokenId: token.id, expectedTokenUpdatedAt: token.updatedAt, open: false });
    expect(doorChoice(locked, Date.now()).interaction).toBeUndefined();
    expect(renderToStaticMarkup(<View vision={{ ...frame, doorOffers: [locked] }} />)).toContain("Door locked");
  });

  it("supports asking, withdrawing, decline status and local expiry", () => {
    const ask = { ...offer, locked: true, access: "ask" } as const;
    const request = { id: "req", expiresAt: active, declined: false };
    const choose = (update: Partial<DoorOffer>) => doorChoice({ ...ask, ...update }, Date.now());
    expect(choose({})).toMatchObject({ label: "Ask to unlock door", interaction: { action: "ask", open: true } });
    expect(choose({ request }).interaction).toEqual({ action: "withdraw", requestId: request.id });
    expect(choose({ request: { ...request, declined: true } }).status).toBe("GM declined");
    expect(choose({ request: { ...request, expiresAt: past } }).interaction?.action).toBe("ask");
  });

  it("reviews other floors privately and requests explicit unlocking on locked approvals alone", () => {
    const away = { ...prompt, sceneId: "upper", sceneUpdatedAt: past };
    const html = renderToStaticMarkup(<View vision={{ ...frame, doorOffers: undefined, doorPrompts: [away] }} />);
    expect(html).toContain("Door requests (1)");
    expect(html).not.toContain("door-marker");
    expect(html).toContain("Unlock &amp; open door");
    expect(html).toContain("Sam &lt;script&gt;");
    expect(reviewCommand(away, true)).toEqual({ sceneId: "upper", wallId: "oak", expectedUpdatedAt: past,
      interaction: { action: "approve", requestId: "req", unlock: true } });
    expect(reviewCommand(prompt, false).interaction).toEqual({ action: "decline", requestId: "req" });
    expect(reviewCommand({ ...prompt, locked: false }, true).interaction).not.toHaveProperty("unlock");
    expect(renderToStaticMarkup(<View vision={{ ...frame, doorOffers: undefined, doorPrompts: [{ ...away, expiresAt: past }] }} />)).toBe("");
  });
});
