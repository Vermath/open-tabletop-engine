export const keyboardShortcutRows: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: "Ctrl+K", label: "Command palette" },
  { keys: "Tab", label: "Find links to the inspector, map and chat message field" },
  { keys: "Shift+Tab", label: "From the map or active inspector tab, find the return link" },
  { keys: "F", label: "Focus the battle map" },
  { keys: "[", label: "Shrink or expand the sidebar" },
  { keys: "]", label: "Hide or show the inspector" },
  { keys: "1–6", label: "Use a personal hotbar slot on the live map" },
  { keys: "Shift+1–3", label: "Switch hotbar to Play, Combat or Social" },
  { keys: "V", label: "Select tool" },
  { keys: "R", label: "Ruler" },
  { keys: "C", label: "Measure circle" },
  { keys: "O", label: "Measure cone" },
  { keys: "P", label: "Ping" },
  { keys: "D", label: "Draw" },
  { keys: "A", label: "Area template" },
  { keys: "Arrow keys", label: "Move a focused token or position the active board tool" },
  { keys: "Shift+Arrow", label: "Move a focused token by one pixel" },
  { keys: "Enter / Space", label: "Start or finish a keyboard board gesture" },
  { keys: "Shift+Click", label: "Multi-select tokens" },
  { keys: "Scroll", label: "Zoom the map at the pointer" },
  { keys: "Right-drag", label: "Pan the map (also Alt+drag or middle-drag)" },
  { keys: "Right-click", label: "Open token actions (Shift+F10 from the keyboard)" },
  { keys: "Esc", label: "Close panels and dialogs" },
  { keys: "?", label: "Toggle this overlay" }
];

export const bannerHiddenStorageKey = "otte:bannerHidden";
export const mapDockOpenStorageKey = "otte:mapDockOpen";
export const mapToolsHiddenStorageKey = "otte:mapToolsHidden";
export const quickCreateOpenStorageKey = "otte:quickCreateOpen";

export type TabletopWorkspaceMode = "live" | "prep" | "manage";

export const workspaceInspectorTabs = {
  live: ["actors", "compendium", "handouts", "journal", "search", "chat", "combat"],
  prep: ["actors", "compendium", "sessions", "worlds", "handouts", "journal", "memory", "search", "content", "plugins"],
  manage: ["actors", "compendium", "journal", "content", "plugins"],
} as const satisfies Record<TabletopWorkspaceMode, readonly string[]>;

export type InspectorTab = typeof workspaceInspectorTabs[TabletopWorkspaceMode][number];

export function isInspectorTabAllowed(mode: TabletopWorkspaceMode, tab: string): tab is InspectorTab {
  const tabs: readonly string[] = workspaceInspectorTabs[mode];
  return tabs.includes(tab);
}

export function closeWorkspaceDialogState(clearTransientState: () => void, ...setOpen: Array<(open: boolean) => void>): void {
  clearTransientState();
  for (const setter of setOpen) setter(false);
}
