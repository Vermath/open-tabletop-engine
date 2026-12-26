import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankCanvasDemoCampaignId, blankCanvasDemoNotice, blankCanvasDemoSceneId, blankCanvasDemoUserId, createBlankCanvasDemoAsset, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");
const sessionEntrySource = readUiSource(resolve(__dirname, "use-session-entry.tsx"), "utf8").replace(/\r\n/g, "\n");

describe("blank canvas demo", () => {
  it("builds a blank campaign snapshot for the normal tabletop shell", () => {
    const snapshot = createBlankCanvasDemoSnapshot("2026-05-26T12:00:00.000Z");
    const permissions = snapshot.members[0]?.permissions ?? [];

    expect(snapshot.session?.user.id).toBe(blankCanvasDemoUserId);
    expect(snapshot.campaigns[0]).toMatchObject({
      id: blankCanvasDemoCampaignId,
      name: "Blank Canvas Demo",
      ownerUserId: blankCanvasDemoUserId
    });
    expect(snapshot.scenes[0]).toMatchObject({
      id: blankCanvasDemoSceneId,
      campaignId: blankCanvasDemoCampaignId,
      name: "Blank Canvas",
      active: true,
      width: 1200,
      height: 800,
      gridType: "square",
      gridSize: 50
    });
    expect(snapshot.tokens).toEqual([]);
    expect(permissions).toEqual(
      expect.arrayContaining([
        "campaign.read",
        "campaign.update",
        "scene.read",
        "scene.create",
        "scene.update",
        "scene.delete",
        "scene.activate",
        "token.read",
        "token.create",
        "token.update",
        "token.move",
        "token.delete",
        "token.reveal",
        "actor.read",
        "actor.create",
        "actor.update",
        "actor.delete",
        "actor.readPrivate",
        "journal.readSecret",
        "journal.create",
        "journal.update",
        "chat.moderate",
        "combat.manage",
        "plugin.install",
        "plugin.configure",
        "dice.roll",
        "ai.use",
        "ai.readGmMemory",
        "ai.proposeChanges",
        "ai.applyChanges"
      ])
    );

    expect(blankCanvasDemoNotice).toContain("reset");
    expect(blankCanvasDemoNotice).toContain("refresh");
  });

  it("creates local-only assets that the normal asset manager can render", () => {
    expect(createBlankCanvasDemoAsset({
      id: "asset_demo_1",
      name: "ruins.png",
      url: "blob:http://table.test/local-map",
      mimeType: "image/png",
      sizeBytes: 2048,
      folder: "maps",
      tags: ["map"],
      timestamp: "2026-07-12T12:00:00.000Z"
    })).toMatchObject({
      id: "asset_demo_1",
      campaignId: blankCanvasDemoCampaignId,
      name: "ruins.png",
      url: "blob:http://table.test/local-map",
      lifecycle: { status: "active", updatedByUserId: blankCanvasDemoUserId }
    });
  });

  it("enters stateless demo mode through the existing app experience", () => {
    expect(appSource).toContain("startBlankCanvasDemo");
    expect(sessionEntrySource).toContain('startLocalDemo("blank")');
    expect(sessionEntrySource).toContain('startLocalDemo("vault")');
    expect(appSource).toContain('launch.kind === "blank"');
    expect(sessionEntrySource).toContain("Try Blank Canvas");
    expect(sessionEntrySource).not.toContain("Demo GM");
    expect(sessionEntrySource).not.toContain('switchSession("usr_demo_gm")');
    expect(appSource).not.toContain("Demo GM");
    expect(appSource).not.toContain('switchSession("usr_demo_gm")');
    expect(appSource).toContain("createBlankCanvasDemoSnapshot()");
    expect(appSource).toContain("blankCanvasDemoOpen");
    expect(appSource).toContain("demo-mode-banner");
    expect(appSource).toContain("persistSceneCanvasTokenMove");
    expect(appSource).toContain("persistSceneCanvasTokenResize");
    expect(appSource).toContain("submitBlankCanvasDemoAiAgentTurn");
    expect(appSource).toContain("applyBlankCanvasDemoProposal");
    expect(appSource).toContain("setStatelessDemoApiMode(true)");
    expect(appSource).toContain('resetWorkspaceNavigation("prep", "content")');
    const assets = readUiSource(resolve(__dirname, "use-table-assets.ts"), "utf8");
    expect(assets).toContain("createBlankCanvasDemoAsset({");
    expect(assets).toContain("if (blankCanvasDemoOpen) return { asset: await prepareLocalAsset(");
    expect(assets).toContain("if (setAsBackground && selected) await setSceneBackgroundFromAsset(asset)");
    expect(appSource).toContain("suppressedStatus: blankCanvasDemoNotice })");
    expect(readUiSource(resolve(__dirname, "status-toasts.ts"), "utf8")).toContain("if (text === suppressedStatus) return;");
    expect(appSource).not.toContain("!blankCanvasDemoOpen && aiAgentOpen");
    expect(appSource).not.toContain("{!blankCanvasDemoOpen && (");
    expect(appSource).not.toContain("<DemoCanvas");
    expect(appSource).not.toContain('from "./DemoCanvas.js"');
  });

  it("separates demos, invite entry, and account recovery into clear paths", () => {
    expect(sessionEntrySource).toContain("Explore without setup");
    expect(sessionEntrySource).toMatch(/import\.meta\.env\.DEV && \(\s*<button[^\n]+startDemoSession\(\)[^\n]+>\s*<Users [^>]+> Explore demo/);
    expect(sessionEntrySource).toContain("Account help");
    expect(sessionEntrySource).toContain("Forgot password?");
    expect(sessionEntrySource).toContain("Back to sign in");
    expect(sessionEntrySource).toContain("Join a game");
    expect(sessionEntrySource).toContain("Start a campaign");
    expect(sessionEntrySource).toContain("Invite link or code");
    expect(sessionEntrySource).toContain("Existing account");
    expect(sessionEntrySource).toContain("New account");
    expect(sessionEntrySource).toContain('aria-label="Invite MFA code or recovery code"');
    expect(sessionEntrySource.match(/\{renderInviteFields\(\)\}/g)).toHaveLength(2);
    expect(sessionEntrySource).not.toContain("Or try it without an account");
  });
});
