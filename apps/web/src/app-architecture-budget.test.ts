import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(resolve(__dirname, name), "utf8").replace(/\r\n/g, "\n");
const appSource = source("App.tsx");
const audioSource = source("audio-workspace.tsx");
const actorActionSource = source("actor-action-review.ts");
const campaignSetupSource = source("campaign-setup-state.ts");
const workspaceConstantsSource = source("workspace-ui-constants.ts");
const startupStateSource = source("startup-state.ts");
const sessionRecapSource = source("session-recap.ts");
const workspaceModules = [
  ["use-workspace-requests.ts", "useWorkspaceRequests"],
  ["use-table-chat.ts", "useTableChat"],
  ["use-workspace-admin.tsx", "useWorkspaceAdmin"],
  ["use-campaign-archives.tsx", "useCampaignArchives"],
  ["use-account-settings.tsx", "useAccountSettings"],
  ["use-campaign-people.tsx", "useCampaignPeople"],
  ["use-campaign-setup.tsx", "useCampaignSetup"],
  ["use-campaign-settings.tsx", "useCampaignSettings"],
  ["use-scene-creation.tsx", "useSceneCreation"],
  ["use-scene-library.tsx", "useSceneLibrary"],
  ["use-scene-editor.tsx", "useSceneEditor"],
  ["use-actor-records.ts", "useActorRecords"],
  ["use-actor-sheet.ts", "useActorSheet"],
  ["use-inventory-actions.ts", "useInventoryActions"],
  ["use-combat-session.ts", "useCombatSession"],
  ["use-actor-compendium.ts", "useActorCompendium"],
  ["use-character-creation.tsx", "useCharacterCreation"],
  ["use-character-advancement.tsx", "useCharacterAdvancement"],
  ["use-scene-tools.tsx", "useSceneTools"],
  ["use-token-mutations.ts", "useTokenMutations"],
  ["use-journal-actions.ts", "useJournalActions"],
  ["use-soundboard.ts", "useSoundboard"],
  ["use-board-history.ts", "useBoardHistory"],
  ["use-board-sync.ts", "useBoardSync"],
  ["use-actor-actions.ts", "useActorActions"],
  ["templates/actions.ts", "templateActions", "annotation-settings.tsx"],
  ["use-roll-damage.tsx", "useRollDamage"],
  ["campaign-plugin-actions.ts", "campaignPluginActions"],
  ["canvas-asset-dock.tsx", "useAssetPicker"],
  ["use-table-assets.ts", "useTableAssets"],
  ["use-board-selection.ts", "useBoardSelection"],
  ["use-live-connection.ts", "useLiveConnection"],
  ["use-profile-preferences.ts", "useProfilePreferences"]
] as const;

describe("App shell architecture budget", () => {
  it("keeps the application shell below the decomposition budget", () => {
    expect(appSource.trimEnd().split("\n").length).toBeLessThanOrEqual(4_560);
  });

  it("runs every workspace hook before returning the loading or login screens", () => {
    const start = appSource.indexOf("  if (sessionEntry) return");
    expect(start).toBeGreaterThan(0);
    const workspace = appSource.slice(start, appSource.indexOf("\n}", start));
    expect(workspace.match(/\buse[A-Z]\w*\s*\(/g) ?? []).toEqual([]);
  });

  it("keeps entry and authentication independent of the live tabletop", () => {
    const root = source("session-root.tsx");
    expect(root).toContain('() => import("./App.js")');
    expect(root).toContain("useSessionEntry()");
    expect(source("main.tsx")).toContain("<SessionRoot />");
    expect(source("use-session-entry.tsx")).toContain("useSessionCredentials()");
    for (const file of ["main.tsx", "session-root.tsx", "use-session-entry.tsx", "use-session-credentials.ts"]) {
      expect(source(file)).not.toMatch(/from ["']\.\/(?:App|scene-canvas|use-workspace-requests)(?:\.js)?["']/);
    }
  });

  it.each(workspaceModules)("keeps %s independent of the shell", (file, entry, caller?: string) => {
    const implementation = source(file);
    expect(caller ? source(caller) : appSource).toContain(`${entry}(`);
    if (caller) expect(appSource).not.toContain(`from "./${file.replace(/\.ts$/, ".js")}"`);
    expect(implementation).toContain(`export function ${entry}(`);
    expect(implementation).not.toMatch(/from ["']\.\/App(?:\.js)?["']/);
    expect(implementation.trimEnd().split("\n").length).toBeLessThanOrEqual(3_500);
  });

  it("keeps extracted non-AI concerns behind explicit module boundaries", () => {
    expect(appSource).toContain('from "./audio-workspace.js"');
    expect(source("use-actor-actions.ts")).toContain('from "./actor-action-review.js"');
    expect(source("use-campaign-setup.tsx")).toContain('from "./campaign-setup-state.js"');
    expect(appSource).toContain('from "./workspace-ui-constants.js"');
    expect(appSource).toContain('from "./startup-state.js"');
    expect(source("use-journal-actions.ts")).toContain('from "./session-recap.js"');
    expect(appSource).not.toContain("function AudioPlaybackLayer(");
    expect(appSource).not.toContain("function AudioSoundboard(");
    expect(appSource).not.toContain("interface PreparedActorActionResponse");
    expect(appSource).not.toContain("interface CampaignSetupProgress");
    expect(appSource).not.toContain("function generateSessionRecapBody(");
    expect(appSource).not.toMatch(/function (submitChatCommand|createBlankCanvasDemoRoll|mutateCardDeck|mutateRollableTable)\(/);
  });

  it("keeps the extracted modules focused and independent of AI behavior", () => {
    for (const extractedSource of [audioSource, actorActionSource, campaignSetupSource, workspaceConstantsSource, startupStateSource, sessionRecapSource, source("use-table-chat.ts")]) {
      expect(extractedSource).not.toMatch(/AiAgent|ai-agent|\/ai\//);
    }
  });
});
