import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionMapTarget, actionMapTargets } from "./action-map-target.js";

const source = { id: "caster", actorId: "a", sceneId: "here", hidden: false };
const ally = { ...source, id: "ally", actorId: "b" };
const actors = new Map([["a", {}], ["b", {}]]);

describe("action map targets", () => {
  it("includes each visible player piece for an eligible actor, including the source and legacy tokens", () => {
    const targets = actionMapTargets("here", [
      source, { ...ally, layer: "player" }, { ...ally, id: "alias" },
      { ...ally, id: "secret", hidden: true }, { ...ally, id: "gm", layer: "gm" },
      { ...ally, id: "prop", layer: "map" }, { ...ally, id: "unlinked", actorId: undefined },
      { ...ally, id: "ineligible", actorId: "c" }, { ...ally, id: "elsewhere", sceneId: "away" }
    ], actors);
    expect([...targets]).toEqual([["caster", "a"], ["ally", "b"], ["alias", "b"]]);
  });

  it("starts disarmed and disappears when no tokens are still eligible", () => {
    const render = (eligible: typeof actors) => renderToStaticMarkup(<ActionMapTarget label="Heal"
      tokens={[ally]} sceneId="here" actors={eligible} select={() => { throw Error("Selected on render"); }}
      publish={() => { throw Error("Armed on render"); }} />);
    expect(render(actors)).toContain('aria-pressed="false"');
    expect(render(new Map([["a", {}]]))).toBe("");
  });
});
