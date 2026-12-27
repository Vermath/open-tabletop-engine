import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8");
const agentPanelSource = readUiSource(resolve(__dirname, "ai-agent-panel.tsx"), "utf8");
const actorPanelSource = readUiSource(resolve(__dirname, "actor-panel.tsx"), "utf8");
const actorPlacementTraySource = readUiSource(resolve(__dirname, "actor-placement-tray.tsx"), "utf8");
const sceneCanvasSource = readUiSource(resolve(__dirname, "scene-canvas.tsx"), "utf8");
const tokenMotionSource = readUiSource(resolve(__dirname, "board-token-motion.ts"), "utf8");
const tokenGeometrySource = readUiSource(resolve(__dirname, "board-token-geometry.ts"), "utf8");
const boardTokenSource = readUiSource(resolve(__dirname, "board-token.tsx"), "utf8");
const stylesSource = readUiSource(resolve(__dirname, "styles.css"), "utf8");

describe("actor panel layout", () => {
  it("keeps dense actor and token details collapsed in the inspector and exposes a wide sheet surface", () => {
    expect(actorPanelSource).toContain("actor-sidebar-summary");
    expect(actorPanelSource).toContain("actor-detail-disclosure");
    expect(actorPanelSource).toContain("actor-token-editor");
    expect(stylesSource).toContain(".actor-sheet-popout");
    expect(stylesSource).toContain(".actor-sidebar-summary");
  });

  it("keeps party and adversary rails separate and scrollable", () => {
    expect(appSource).toContain('<TableRoster');
    expect(readUiSource(resolve(__dirname, "table-roster.tsx"), "utf8")).toContain('aria-label="Adversaries"');
    expect(appSource).toContain("actorRoster(snapshot.actors, snapshot.tokens");
    expect(stylesSource).toContain(".party-rail.adversary-rail");
    expect(stylesSource).toContain("max-height: min(34svh, 320px);");
    expect(stylesSource).toContain("overflow: auto;");
  });

  it("keeps disclosure glyphs decorative instead of exposing orphan plus text", () => {
    const disclosureGlyph = stylesSource.match(/\.create-drawer > summary::after \{(?<rules>[\s\S]*?)\n\}/)?.groups?.rules;

    expect(disclosureGlyph).toContain('content: "";');
    expect(disclosureGlyph).toContain("linear-gradient(currentColor, currentColor)");
    expect(disclosureGlyph).not.toContain('content: "+";');
  });

  it("lets users stop a running AI agent turn and removes the old AI edit-layer control", () => {
    expect(appSource).toContain("onStop={stopAiAgentTurn}");
    expect(agentPanelSource).toContain("ai-agent-stop-button");
    expect(agentPanelSource).toContain("onClick={props.onStop}");
    expect(appSource).toContain("Agent turn stopped.");
    expect(appSource + agentPanelSource).not.toContain("Proposal-first");
    expect(stylesSource).toContain("padding: 10px 28px 28px 0;");
    expect(appSource + agentPanelSource).not.toContain('aria-label="AI edit layer controls"');
  });

  it("does not silently cap full-sheet, targeting, or actor-placement records", () => {
    expect(actorPlacementTraySource).toContain('aria-label="Search actors to place"');
    expect(actorPlacementTraySource).toContain("placeableActors.map");
    expect(actorPanelSource).toContain("actorItems.map");
    expect(actorPanelSource).toContain("rollActions.map");
    expect(actorPanelSource).toContain("featureActions.map");
    expect(actorPanelSource).toContain("tokenActionTargetOptions.map");
    expect(actorPanelSource).not.toContain("filteredActorItems.slice(0, 16)");
    expect(actorPanelSource).not.toContain("props.actors.slice(0, 8)");
  });

  it("bounds only the area/lasso name preview while applying the complete target set", () => {
    expect(actorPanelSource).toContain("areaTargetTokens.slice(0, 6).map");
    expect(actorPanelSource).toContain("lassoTargetTokens.slice(0, 6).map");
    expect(actorPanelSource).toContain("+{formatNumber(areaTargetTokens.length - 6)} more");
    expect(actorPanelSource).toContain("+{formatNumber(lassoTargetTokens.length - 6)} more");
    expect(actorPanelSource).toContain("props.targetTokens(areaTargetTokenIds, true)");
    expect(actorPanelSource).toContain("props.targetTokens(areaTargetTokenIds, false)");
    expect(actorPanelSource).toContain("props.targetTokens(lassoTargetTokenIds, true)");
    expect(actorPanelSource).toContain("props.targetTokens(lassoTargetTokenIds, false)");
  });

  it("keeps board tokens readable inside a full grid square", () => {
    expect(tokenMotionSource).toContain("const tokenVisualScale = 0.92;");
    expect(tokenMotionSource).toContain("const largeTokenVisualScale = 0.96;");
    expect(tokenGeometrySource).toContain("tokenCoordinatesFromCenter");
  });

  it("exposes token resize handles and selectable map backgrounds on the board", () => {
    expect(tokenGeometrySource).toContain("tokenResizeHandles");
    expect(sceneCanvasSource).toContain("onTokenResizeCommit");
    expect(sceneCanvasSource).toContain("scene-map-hitbox");
    expect(boardTokenSource).toContain("token-resize-corner");
    expect(boardTokenSource).toContain("token-selection-frame");
    expect(sceneCanvasSource).toContain("resizeHandles={canResize ? tokenCornerResizeHandles : undefined}");
    expect(sceneCanvasSource).toContain("if (token) startTokenResize(token, handleId as TokenResizeHandle, event);");
    expect(stylesSource).toContain(".token-resize-handle");
    expect(stylesSource).toContain("pointer-events: none");
    expect(stylesSource).toContain(".scene-map-hitbox.selected");
  });

  it("opens the real sign-in surface when agent calls lose the session token", () => {
    expect(appSource).toContain("function requireInteractiveSignIn");
    expect(appSource).toContain("clearSession();");
    expect(appSource).toContain("isSessionAuthError(error)");
    expect(appSource).toContain("Sign in required.");
  });

  it("removes stale missing proposals from the agent panel instead of keeping dead actions", () => {
    expect(appSource).toContain("isProposalNotFoundError(error)");
    expect(appSource).toContain("Proposal no longer exists");
    expect(appSource).toContain("proposals: current.proposals.filter((item) => item.id !== proposal.id)");
  });
});
