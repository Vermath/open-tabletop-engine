import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { blankCanvasTableRoll } from "./blank-canvas-demo.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";
import { vaultProgress } from "./vault-challenge.js";
import { useVaultAdventure, VaultGuide } from "./vault-guide.js";

function Trial({ rolls, canHost = true }: { rolls: number[]; canHost?: boolean }) {
  const snapshot = createVaultDemoSnapshot("2026-01-01T00:00:00.000Z", { origin: "https://play.example", pathname: "/" });
  const scene = snapshot.scenes[0]!;
  for (const total of rolls) {
    const check = vaultProgress(snapshot.rolls).choices[0]!;
    const identity = { id: "receipt-" + snapshot.rolls.length, campaignId: scene.campaignId, userId: snapshot.session!.user.id };
    snapshot.rolls.push({ ...blankCanvasTableRoll(identity, "1d20", "public", check.label), total });
  }
  const adventure = useVaultAdventure(scene, snapshot)!;
  return <VaultGuide adventure={adventure} snapshot={snapshot} select={vi.fn()} roll={vi.fn()} move={vi.fn()}
    openDoor={vi.fn()} reset={vi.fn()} runWithFriends={canHost ? vi.fn() : undefined} showLog={vi.fn()} reportError={vi.fn()} />;
}

describe("the Ember Vault guide", () => {
  it("introduces the target, risk and both heroes' checks before the first roll", () => {
    const html = renderToStaticMarkup(<Trial rolls={[]} />);
    expect(html).toContain("Step 1 of 3");
    expect(html).toContain("Roll a total of 12 or more");
    expect(html).toContain('aria-label="Valen · Force the gate · Roll 1d20 + 3"');
    expect(html).toContain('aria-label="Mira · Pick the lock · Roll 1d20 + 3"');
    expect(html).toContain("Two misses seal the vault");
    expect(html).toContain("This adventure resets when you leave or refresh the page.");
  });

  it.each([
    { rolls: [4], cost: "The lock gives with a clang." },
    { rolls: [16, 4], cost: "You slip past, but the sentry hears you." }
  ])("announces the cost of the first miss with the roll and the next action", ({ rolls, cost }) => {
    const html = renderToStaticMarkup(<Trial rolls={rolls} />);
    const live = html.slice(html.indexOf('aria-live="polite"'), html.indexOf('class="vault-guide-actions"'));
    expect(live).toContain('aria-atomic="true"');
    expect(live).toContain("Valen rolled 4 · Miss");
    expect(live).toContain("Misses 1/2");
    expect(live).toContain(cost + " One more miss seals the vault.");
    expect(live).toContain("Drag Valen through or use Move.");
    expect(html).not.toContain("Run this with friends");
  });

  it.each([
    { rolls: [4, 4], ending: "The vault sealed", explanation: "Two misses sound the alarm." },
    { rolls: [16, 16, 4], ending: "Ember key recovered", explanation: "The ward cracks with a bang." },
    { rolls: [4, 16, 16], ending: "Ember key recovered", explanation: "The blue ward fades." }
  ])("keeps both local actions at $ending with a host-only setup handoff", ({ rolls, ending, explanation }) => {
    const html = renderToStaticMarkup(<Trial rolls={rolls} />);
    expect(html).toContain(ending);
    expect(html).toContain(explanation);
    expect(html).not.toContain("One more miss");
    expect(html).toContain("Run this with friends");
    const local = renderToStaticMarkup(<Trial rolls={rolls} canHost={false} />);
    expect(local).not.toContain("Run this with friends");
    for (const view of [html, local]) {
      expect(view).toContain("See rolls");
      expect(view).toContain("Play again");
    }
  });
});
