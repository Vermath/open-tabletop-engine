import { supportsCharacterFiles, type Actor, type MapAsset, type PermissionName, type Scene, type Token } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { canExportCharacter, canReadActorSheet, isAdversaryActor } from "./actor-rails.js";
import type { PaletteCommand } from "./command-palette.js";
import { canTraceImage } from "./map-trace/frame.js";
import type { PaletteTarget } from "./palette-launch.js";
import { partyRollsForSeat } from "./party-roll-access.js";
import { canPreviewPlayerScene } from "./player-preview.js";
import type { WorkspaceMode } from "./workspace-types.js";
import { t } from "./i18n.js";

type Location = "Live" | "Prep" | "Map" | "Character" | "Journal" | "Chat" | "Account";
type Destination = { mode: "live" | "prep" | "manage"; tab?: "actors" | "journal" | "chat" };

function destination(location: Location, mode: WorkspaceMode): Destination {
  if (location === "Account") return { mode: "manage" };
  if (location === "Chat") return { mode: "live", tab: "chat" };
  if (location === "Live" || location === "Prep") return { mode: location === "Prep" ? "prep" : "live" };
  return {
    mode: mode === "prep" ? "prep" : "live",
    tab: location === "Character" ? "actors" : location === "Journal" ? "journal" : undefined,
  };
}

interface Discovery {
  mode: WorkspaceMode;
  seat?: CampaignMemberInfo;
  snapshot: Pick<Snapshot, "actors" | "tokens" | "cardDecks" | "rollableTables" | "partyRollRequests">;
  actor?: Actor;
  token?: Token;
  scene?: Scene;
  map?: MapAsset;
  prep: boolean;
  editing: boolean;
  canPreview: boolean;
  canManagePartyRolls: boolean;
  openSetupWizard?(): void;
  openPlayerPreview?(): void;
  open(target: PaletteTarget, destination: Destination): void;
}

/** Build suggestions from the same live seat and visible records as the
 * launchers. A pinned tool disappears with its grant. Never list private
 * record names, note bodies, request instructions or hand contents here. */
export function paletteDestinations(input: Discovery): PaletteCommand[] {
  const { seat, snapshot, scene, token, actor, map } = input;
  if (!seat?.active || seat.user.id !== seat.userId) return [];
  const { campaignId, userId, permissions } = seat;
  const can = (name: PermissionName) => permissions.includes(name);
  const commands: PaletteCommand[] = [];
  function add(target: PaletteTarget, label: string, hint: Location, keywords: string) {
    commands.push({ id: "tool:" + target, label: t(label), hint: t(hint), keywords: label + " " + keywords, section: "Tools", navigates: true,
      open: () => input.open(target, destination(hint, input.mode)) });
  }

  if (input.openSetupWizard && can("campaign.update")) {
    commands.push({ id: "tool:setup-wizard", label: t("Setup wizard"), hint: t("Account"), keywords: "setup wizard Thistlewick onboarding first run turn on AI OpenAI sign in invite players", section: "Tools", navigates: true, open: input.openSetupWizard });
  }
  add("device-storage", "On this device", "Account", "save local storage drafts autosave recovery offline browser data preferences");
  add("text-size", "Text size", "Account", "font size bigger larger largest compact readability accessibility");
  if (can("campaign.read") && can("journal.read")) {
    add("my-notes", "My notes", "Journal", "private notes notebook personal notes player notes tasks clues remember download save notes");
  }
  if (actor?.campaignId === campaignId && canReadActorSheet(actor, userId, permissions) && supportsCharacterFiles(actor.systemId)) {
    const spells = actor.systemId === "dnd-5e-srd" ? " spells spell slots upcast pact magic ritual concentration save saving throws" : "";
    add("sheet-actions", "Character actions", "Character", "attack roll target resources effects damage healing" + spells);
    if (!isAdversaryActor(actor, snapshot.tokens) && canExportCharacter(actor, userId, permissions)) {
      add("sheet-export", "Export character", "Character", "character export download sheet file copy transfer backup JSON");
    }
  }
  if (scene?.campaignId === campaignId) {
    if (input.openPlayerPreview && input.canPreview && scene.active && canPreviewPlayerScene(can, userId, scene)) {
      commands.push({
        id: "tool:player-preview", section: "Tools", label: t("View as player"), hint: t("Map"),
        keywords: ["preview player view player preview vision fog live to players what can players see", t("player preview"), t("What can players see?")].join(" "),
        navigates: true, open: input.openPlayerPreview,
      });
    }
    add("hotbar", "Edit hotbar", "Live", "shortcuts quick slots actions hot bar favorites favourites pins toolbar");
    if (token?.sceneId === scene.id && (can("token.update") || token.auras?.length)) {
      add("auras", "Token auras", "Character", "aura radius status marker area range target");
    }
    if (can("scene.update")) {
      add("weather", "Scene weather and motion", "Map", "lighting atmosphere rain snow fog storm wind daylight animation");
      if (input.prep && !input.editing && map?.campaignId === campaignId && map.id === scene.backgroundAssetId && canTraceImage(map)) {
        add("trace-map", "Trace map", "Prep", "detect walls doors windows lights from image scan");
      }
    }
  }
  if (input.canPreview && can("campaign.update") && can("actor.readPrivate") && can("scene.update")) {
    add("table-display", "Table display", "Map", "projector TV second screen cast mirror physical grid miniatures projection");
  }
  if (input.prep && !input.editing && can("scene.create")) {
    add("photo-map", "Straighten photo", "Prep", "photo map import scan picture perspective crop");
  }
  const managesParty = input.canManagePartyRolls && can("combat.manage") && ["owner", "gm", "assistant_gm"].includes(seat.role);
  if (managesParty || partyRollsForSeat(snapshot, seat, false, can("dice.roll") && can("actor.read")).length) {
    add("party-rolls", managesParty ? "Party rolls" : "My rolls", "Live", "party checks group check skill challenge roll requests");
  }
  if (can("dice.roll")) add("odds", "Explore dice odds", "Chat", "probability chances success target advantage compare rolls");
  if (managesParty && can("actor.readPrivate") && can("dice.roll")) {
    add("dice-record", "Dice record", "Chat", "fairness audit rerolls unused reviews overrides cheating history held dice GM");
  }
  if (can("chat.read")) {
    const manager = can("campaign.update");
    if (snapshot.cardDecks && (manager || snapshot.cardDecks.some((deck) =>
      deck.campaignId === campaignId && deck.viewerUserId === userId && deck.visibility === "public"))) {
      add("cards", "Card decks", "Chat", "cards draw hand shuffle deal");
    }
    if (snapshot.rollableTables && (manager || (can("dice.roll") && can("chat.write") && snapshot.rollableTables.some((table) =>
      table.campaignId === campaignId && table.visibility === "public")))) {
      add("tables", "Rollable tables", "Chat", "random table draw loot encounter oracle");
    }
  }
  return commands;
}
