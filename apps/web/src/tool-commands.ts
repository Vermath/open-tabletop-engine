import type { PermissionName } from "@open-tabletop/core";
import type { PaletteCommand } from "./command-palette.js";
import { isInspectorTabAllowed, type InspectorTab } from "./workspace-ui-constants.js";
import type { WorkspaceMode } from "./workspace-types.js";

interface ToolContext {
  mode: WorkspaceMode;
  prep: boolean;
  local: boolean;
  hasPermission(permission: PermissionName): boolean;
  showPanel(workspace: "live" | "prep", tab: InspectorTab): void;
  shortcuts(): void;
  createCharacter(): void;
  importCharacter?: () => void;
  importMap(): void;
  soundboard(): void;
  dungeon?: () => void;
  geometry?: () => void;
  mapMemory?: () => void;
  focus?: () => void;
  focused: boolean;
}

const panels = [
  ["actors", "Character sheet", "actors character party token stats inventory attacks health player"],
  ["combat", "Combat tracker", "initiative turn order rounds effects conditions rewards loot"],
  ["chat", "Chat and dice", "rolls whisper history cards card decks tables dice odds"],
  ["compendium", "Compendium", "srd rules items spells classes monsters bestiary"],
  ["handouts", "Handout library", "handouts player documents pictures share"],
  ["journal", "Journal", "notes logs campaign entry lore"],
  ["sessions", "Session desk", "sessions schedule calendar rsvp polls clocks recap preflight table check replay"],
  ["worlds", "Worlds", "locations factions worldbuilding"],
  ["memory", "Canon", "lore memory facts"],
  ["content", "Asset library", "assets upload maps sounds audio portraits imports"],
  ["plugins", "Plugins", "systems sdk extensions"],
] as const satisfies readonly [InspectorTab, string, string][];

/** Navigation only. Each tool still owns its confirmation, draft and mutation checks. */
export function toolCommands(context: ToolContext): PaletteCommand[] {
  const commands: PaletteCommand[] = [];
  function add(id: string, label: string, keywords: string, open?: () => void, hint?: string) {
    if (open) commands.push({ id: "tool:" + id, label, keywords, section: "Tools", open, hint });
  }
  const { hasPermission: can, local } = context;
  add("dungeon", "Build dungeon", "generate map connected rooms seed private key", context.dungeon);
  add("geometry", "Walls and lights", "dynamic lighting darkness doors windows line of sight draw edit", context.geometry);
  add("map-memory", "Map memory", "fog vision exploration explored party paths", context.mapMemory);
  for (const [tab, label, keywords] of panels) {
    const workspace = context.mode === "prep" && context.prep && isInspectorTabAllowed("prep", tab) ? "prep"
      : isInspectorTabAllowed("live", tab) ? "live" : "prep";
    if (workspace === "prep" && !context.prep) continue;
    if (tab === "chat" && !can("chat.read") && !can("dice.roll")) continue;
    if (tab === "actors" && !can("actor.read")) continue;
    const clips = tab === "handouts" && !local && can("scene.create") ? " pdf clip crop redact photo" : "";
    add(tab, "Open " + label, keywords + clips, () => context.showPanel(workspace, tab), workspace === "prep" ? "Prep" : "Live");
  }
  if (can("actor.create")) add("create-actor", "Create a character", "creator new hero sheet", context.createCharacter);
  if (!local) {
    if (can("actor.read")) add("import-actor", "Import character", "file character transfer", context.importCharacter);
    if (can("scene.create")) add("import-map", "Import a Universal VTT map", "uvtt dd2vtt dungeondraft lighting", context.importMap);
    if (can("scene.update")) add("soundboard", "Open soundboard", "music ambient audio playlist cues", context.soundboard);
  }
  add("focus", context.focused ? "Leave map focus" : "Focus the map", "distraction free battle hide rails", context.focus, "F");
  add("shortcuts", "Keyboard shortcuts", "help keys hotkeys controls", context.shortcuts, "?");
  return commands;
}
