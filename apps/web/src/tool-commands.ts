import type { PermissionName } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { campaignRecordPaletteCommands, type PaletteCommand, type RollAudience } from "./command-palette.js";
import { isInspectorTabAllowed, type InspectorTab } from "./workspace-ui-constants.js";
import type { WorkspaceMode } from "./workspace-types.js";
import { t } from "./i18n.js";

interface ToolContext {
  mode: WorkspaceMode;
  prep: boolean;
  local: boolean;
  hasPermission(permission: PermissionName): boolean;
  showPanel(workspace: "live" | "prep", tab: InspectorTab): void;
  shortcuts(): void;
  createCharacter(): void;
  canCreateOwnCharacter?: boolean;
  characterPlans?: { gm: boolean; open(): void };
  importCharacter?: () => void;
  importMap(): void;
  soundboard(): void;
  tableCall?: () => void;
  dungeon?: () => void;
  geometry?: () => void;
  mapMemory?: () => void;
  fogPresets?: () => void;
  focus?: () => void;
  focused: boolean;
  sidebar?: { slim: boolean; toggle(): void };
}

const panels = [
  ["actors", "Character sheet", "actors character party token stats inventory attacks health player"],
  ["combat", "Combat tracker", "initiative turn order rounds effects conditions rewards loot"],
  ["chat", "Chat and dice", "rolls whisper messages chat history"],
  ["compendium", "Compendium", "srd rules items spells classes monsters bestiary"],
  ["handouts", "Handout library", "handouts player documents pictures share"],
  ["journal", "Journal", "shared notes logs campaign entry lore"],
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
    if (open) commands.push({ id: "tool:" + id, label: t(label), keywords: label + " " + keywords, section: "Tools", open, hint: hint && t(hint), navigates: true });
  }
  const { hasPermission: can, local } = context;
  add("dungeon", "Build dungeon", "generate map connected rooms seed private key", context.dungeon);
  add("geometry", "Walls and lights", "dynamic lighting darkness doors windows line of sight draw edit", context.geometry);
  add("map-memory", "Map memory", "fog vision exploration explored party paths", context.mapMemory);
  if (!local && can("token.reveal")) add("fog-presets", "Fog presets", "save apply replace hide reveal vision layout", context.fogPresets);
  for (const [tab, label, keywords] of panels) {
    const workspace = context.mode === "prep" && context.prep && isInspectorTabAllowed("prep", tab) ? "prep"
      : isInspectorTabAllowed("live", tab) ? "live" : "prep";
    if (workspace === "prep" && !context.prep) continue;
    if (tab === "chat" && !can("chat.read") && !can("dice.roll")) continue;
    if (tab === "actors" && !can("actor.read")) continue;
    const clips = tab === "handouts" && !local && can("scene.create") ? " pdf clip crop redact photo" : "";
    add(tab, label, "open " + label + " " + keywords + clips, () => context.showPanel(workspace, tab), workspace === "prep" ? "Prep" : "Live");
  }
  if (can("actor.create") || (!local && context.canCreateOwnCharacter)) add("create-actor", "Create a character", "creator new hero sheet", context.createCharacter);
  if (!local) {
    if (context.characterPlans && can("actor.read")) add("character-plans",
      context.characterPlans.gm ? "Review character plans" : "Plan a character",
      "character creator build hero level one player GM send approval proposals review feedback",
      context.characterPlans.open);
    if (can("actor.read")) add("import-actor", "Import character", "file character transfer", context.importCharacter);
    if (can("scene.create")) add("import-map", "Import a Universal VTT map", "uvtt dd2vtt dungeondraft lighting", context.importMap);
    if (can("scene.update")) add("soundboard", "Soundboard", "music ambient audio playlist cues", context.soundboard);
    else add("listening", "Listening settings", "music ambient audio mute volume", context.soundboard);
    add("call", "Table call", "voice microphone camera video chat screen share private conversation", context.tableCall);
  }
  add("focus", context.focused ? "Leave map focus" : "Focus the map", "distraction free battle hide rails", context.focus, "F");
  if (context.sidebar) add("sidebar", context.sidebar.slim ? "Expand sidebar" : "Collapse sidebar", "left navigation rail hide show panel wider map space", context.sidebar.toggle, "[");
  add("shortcuts", "Keyboard shortcuts", "help keys hotkeys controls", context.shortcuts, "?");
  return commands;
}

interface WorkspaceTools extends ToolContext {
  destinations?: PaletteCommand[];
  snapshot: Pick<Snapshot, "actors" | "journals" | "campaigns">;
  scenes: ReadonlyArray<{ id: string; name: string; folder?: string }>;
  workspaces: ReadonlyArray<{ id: WorkspaceMode; label: string }>;
  campaignId: string;
  macros(): PaletteCommand[];
  formulas: readonly string[];
  rollAudience?: RollAudience;
  openScene(id: string): void;
  switchCampaign(id: string): void;
  switchMode(mode: WorkspaceMode): void;
  openActor(id: string): void;
  openJournal(id: string): void;
  openEncounter(): void;
  runMacro(id: string): void;
  toggleTheme(): void;
  themeActionLabel: string;
  toggleDice3d(): void;
  dice3dActionLabel: string;
}

/** Bind a command to the exact accessible record that supplied its label. */
export function workspaceCommands(options: WorkspaceTools): PaletteCommand[] {
  const { snapshot, hasPermission, mode, rollAudience } = options;
  const commands = [...toolCommands(options), ...(options.destinations ?? [])];
  for (const workspace of options.workspaces) commands.push({
    id: "workspace:" + workspace.id, label: "Go to " + workspace.label, section: "Workspace",
    keywords: "workspace mode switch view", open: () => options.switchMode(workspace.id),
  });
  commands.push({
    id: "action:campaign-search", label: "Search this campaign", section: "Actions", navigates: true,
    keywords: "find anything world scene actor item journal handout encounter canon chat roll",
    open: () => options.showPanel(mode === "prep" ? "prep" : "live", "search"),
  });
  if (hasPermission("combat.manage")) commands.push({
    id: "action:encounter-builder", label: "Open Encounter Builder", section: "Actions", navigates: true,
    keywords: "prep combat monsters difficulty initiative", open: options.openEncounter,
  });
  commands.push({ id: "action:theme", label: options.themeActionLabel, section: "Actions", keywords: "appearance midnight ember dark colors look", open: options.toggleTheme });
  commands.push({ id: "action:dice3d", label: options.dice3dActionLabel, section: "Actions", keywords: "dice animation roll tray three text only", open: options.toggleDice3d });
  for (const scene of options.scenes) commands.push({
    id: "scene:" + scene.id, label: "Open scene: " + scene.name, section: "Scenes", hint: scene.folder || undefined,
    keywords: "map board jump", open: () => options.openScene(scene.id),
  });
  commands.push(...campaignRecordPaletteCommands({
    actors: snapshot.actors, journals: snapshot.journals, includeJournals: options.prep,
    openActor: options.openActor, openJournal: options.openJournal,
  }));
  for (const campaign of snapshot.campaigns) {
    if (campaign.id !== options.campaignId) commands.push({
      id: "campaign:" + campaign.id, label: "Switch campaign: " + campaign.name, section: "Campaigns",
      keywords: "game world table", navigates: true, open: () => options.switchCampaign(campaign.id),
    });
  }
  if (hasPermission("dice.roll")) {
    for (const command of options.macros()) commands.push({ ...command, open: () => options.runMacro(command.id) });
    if (rollAudience) for (const formula of new Set(options.formulas)) {
      if (formula.includes("@") || /^\/gmroll\s/i.test(formula)) continue;
      commands.push({ id: "roll:" + formula, formula, label: "Roll " + formula, section: "Dice", hint: rollAudience, keywords: "dice roll" });
    }
  }
  return commands;
}
