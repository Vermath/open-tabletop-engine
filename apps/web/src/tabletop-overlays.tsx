import {
  ChartColumn, CircleDashed, CloudRain, Download, HardDrive, Monitor, NotebookPen, ScanLine, SlidersHorizontal, Spade, Table, Waypoints,
  BookOpen, Boxes, Brain, BrickWall, Castle, Clock, Dices, Eye, FileText, Focus, Globe2, Headphones,
  Keyboard, Map as MapIcon, MessageSquare, Music, Phone, Pin, RefreshCw, ScrollText, Search,
  Settings2, Sparkles, Swords, Upload, UserPlus, Users, X, type LucideIcon,
} from "lucide-react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { initialStoredId, persistStoredId } from "./startup-state.js";
import { movePaletteIndex, paletteResults, parsePinnedTools, type PaletteCommand, type RollAudience } from "./command-palette.js";
import { dieShapeName, dieShapePoints, type DiceCastPlan } from "./dice-3d.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { useInterfacePresence, useLeavingInterfaceItems } from "./interface-presence.js";
import { formatNumber } from "./sheet-format.js";
import { keyboardShortcutRows } from "./workspace-ui-constants.js";
import { t } from "./i18n.js";

interface CommandPaletteProps {
  commands: PaletteCommand[];
  pinKey: string;
  rollAudience?: RollAudience;
  onRun(command: PaletteCommand): void;
  onClose(): void;
}

export function CommandPalette({ open, ...props }: CommandPaletteProps & { open: boolean }) {
  const { mounted, closing } = useInterfacePresence(open);
  return mounted ? <CommandPaletteContents key={props.pinKey} {...props} closing={closing} /> : null;
}

const toolIcons: Record<string, LucideIcon> = {
  actors: Users, combat: Swords, chat: MessageSquare, compendium: BookOpen, handouts: FileText,
  journal: ScrollText, sessions: Clock, worlds: Globe2, memory: Brain, content: Upload, plugins: Boxes,
  dungeon: Castle, geometry: BrickWall, "map-memory": Eye, "create-actor": UserPlus, "import-actor": Upload,
  "import-map": MapIcon, soundboard: Music, listening: Headphones, call: Phone, focus: Focus, shortcuts: Keyboard,
  "my-notes": NotebookPen, "device-storage": HardDrive, "party-rolls": Dices, "table-display": Monitor,
  "sheet-actions": Swords, "sheet-export": Download, hotbar: SlidersHorizontal, auras: CircleDashed,
  weather: CloudRain, "photo-map": ScanLine, "trace-map": Waypoints, cards: Spade, tables: Table, odds: ChartColumn,
};
const sectionIcons: Record<string, LucideIcon> = {
  Campaigns: Globe2, Dice: Dices, Scenes: MapIcon, Journal: ScrollText, Actors: Users, Workspace: Boxes, Actions: Settings2,
};
const pageSize = 60;
function CommandPaletteContents(props: CommandPaletteProps & { closing: boolean }) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("");
  const [pins, setPins] = useState(() => parsePinnedTools(initialStoredId(props.pinKey, "[]")));
  const [pinMode, setPinMode] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [limit, setLimit] = useState(pageSize);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useModalAccessibility<HTMLDivElement>(props.onClose, { enabled: !props.closing, initialFocusRef: inputRef });

  const results = useMemo(() => paletteResults(props.commands, query, pinMode ? "Tools" : section, pinMode ? [] : pins, props.rollAudience),
    [props.commands, query, pinMode, section, pins, props.rollAudience]);
  const active = Math.max(0, Math.min(activeIndex, results.length - 1));
  const count = Math.max(limit, active + 1);
  const optionId = (index: number) => listId + "-" + index;

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, query, section, pinMode]);

  function reset(value = "") {
    setQuery(value);
    setActiveIndex(0);
    setLimit(pageSize);
    if (listRef.current) listRef.current.scrollTop = 0;
  }
  function select(command: PaletteCommand) {
    if (props.closing) return;
    if (!pinMode) return props.onRun(command);
    const next = pins.includes(command.id) ? pins.filter((id) => id !== command.id) : [command.id, ...pins];
    persistStoredId(props.pinKey, JSON.stringify(next));
    setPins(next);
    inputRef.current?.focus();
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(movePaletteIndex(active, event.key === "ArrowDown" ? 1 : -1, results.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = results[active];
      if (target && !event.repeat) select(target);
    }
  }
  return (
    <div
      className={props.closing ? "command-palette-backdrop interface-exiting" : "command-palette-backdrop"}
      inert={props.closing}
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      <div ref={dialogRef} className="command-palette" role="dialog" aria-modal={props.closing ? undefined : true} aria-label={t("Command palette")} tabIndex={-1}>
        <div className="command-palette-input-row">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef} role="combobox" autoComplete="off" spellCheck={false} aria-autocomplete="list"
            aria-label={t("Command palette search")} aria-controls={listId} aria-expanded="true"
            aria-activedescendant={results.length ? optionId(active) : undefined}
            placeholder={pinMode ? t("Choose tools to pin…") : props.rollAudience ? t("Find a tool, name or roll…") : t("Find a tool or name…")}
            value={query} onChange={(event) => reset(event.target.value)} onKeyDown={onKeyDown}
          />
          <button type="button" className="icon-button" onClick={props.onClose} aria-label={t("Close command palette")} title={t("Close (Esc)")}><X size={16} /></button>
        </div>
        <div className="command-palette-filters">
          {pinMode ? <span>{t("Pin tools for this campaign")}</span> :
            <select aria-label={t("Filter commands")} value={section} onChange={(event) => {
              setSection(event.target.value);
              reset(query);
              inputRef.current?.focus();
            }}>
              <option value="">{t("All commands")}</option>
              {[...new Set(props.commands.map((item) => item.section))].sort().map((name) => <option key={name} value={name}>{t(name)}</option>)}
            </select>}
          <button type="button" className="ghost-button small" aria-pressed={pinMode} onClick={() => {
            setSection("");
            reset();
            setPinMode(!pinMode);
            inputRef.current?.focus();
          }}><Pin size={14} aria-hidden="true" />{pinMode ? t("Done") : t("Pin tools")}</button>
        </div>
        <div className="command-palette-list" id={listId} ref={listRef} role="listbox" aria-label={t("Command results")}
          onScroll={({ currentTarget: list }) => {
            if (count < results.length && list.scrollTop + list.clientHeight > list.scrollHeight - 120) setLimit(count + pageSize);
          }}>
          {results.slice(0, count).map((command, index) => {
            const pinned = pins.includes(command.id);
            const Icon = pinMode ? Pin : toolIcons[command.id.slice(5)] ?? sectionIcons[command.section] ?? Sparkles;
            return (
              <button
                key={command.id} type="button" role="option" id={optionId(index)} tabIndex={-1}
                aria-selected={index === active} aria-checked={pinMode ? pinned : undefined}
                aria-posinset={index + 1} aria-setsize={results.length}
                data-active={index === active ? "true" : undefined}
                className={index === active ? "command-palette-item active" : "command-palette-item"}
                onPointerMove={(event) => { if (event.pointerType === "mouse") setActiveIndex(index); }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(command)}
              >
                <Icon size={16} aria-hidden="true" className={pinMode && pinned ? "palette-pinned" : undefined} />
                <span className="command-palette-item-label">{command.label}</span>
                {command.hint && <small>{command.hint}</small>}
                {!pinMode && pinned && <Pin size={13} aria-label={t("Pinned")} className="palette-pinned" />}
                {!pinMode && !section && command.section !== "Tools" && <span className="command-palette-item-section">{t(command.section)}</span>}
              </button>
            );
          })}
        </div>
        <footer className="command-palette-footer">
          <span role="status">{results.length ? t("{0} of {1}", active + 1, results.length) : t("No matching commands")}</span>
          {results.length ? <>
            <span><kbd>↑</kbd><kbd>↓</kbd> {t("navigate")}</span>
            <span><kbd>{t("Enter")}</kbd> {pinMode ? pins.includes(results[active]?.id ?? "") ? t("unpin") : t("pin")
              : results[active]?.formula ? t("roll") : results[active]?.section === "Tools" ? t("open") : t("run")}</span>
          </> : <button className="ghost-button small" type="button" onClick={() => {
            if (section) setSection("");
            else reset();
            inputRef.current?.focus();
          }}>{section ? t("Clear filter") : t("Clear search")}</button>}
        </footer>
      </div>
    </div>
  );
}

export function DiceCastOverlay(props: { casts: DiceCastPlan[] }) {
  return (
    <div className="dice-cast-overlay" aria-hidden="true">
      {props.casts.map((cast) => (
        <div className={["dice-cast", cast.settleMs === 0 && "dice-cast-static", cast.highlight && `dice-cast-${cast.highlight}`].filter(Boolean).join(" ")} key={cast.rollId}>
          <div className="dice-cast-dice">
            {cast.dice.map((die) => {
              const shape = dieShapeName(die.fate ? 6 : die.sides);
              const points = dieShapePoints(shape);
              const face = die.fate ? "plain" : die.success !== undefined ? (die.success ? "crit" : "plain")
                : die.value >= die.sides ? "crit" : die.value === 1 ? "fumble" : "plain";
              const value = die.fate ? (die.value < 0 ? "−" : die.value > 0 ? "+" : "0") : die.value;
              const style = {
                "--cast-delay": `${die.delayMs}ms`,
                "--cast-spin-x": `${die.spinXTurns}turn`,
                "--cast-spin-y": `${die.spinYTurns}turn`,
                "--cast-from-x": `${die.fromXVmin}vmin`,
                "--cast-from-y": `${die.fromYVmin}vmin`,
                "--cast-rest": `${360 + die.restTiltDeg}deg`,
                "--cast-final-opacity": die.kept ? 1 : 0.4
              } as CSSProperties;
              return (
                <span className={`dice-cast-die dice-cast-die-${shape} dice-cast-die-${face}${die.kept ? "" : " dice-cast-die-dropped"}`} key={die.id} style={style}>
                  <svg viewBox="0 0 48 48" aria-hidden="true">
                    {points ? <polygon className="dice-cast-face" points={points} /> : <rect className="dice-cast-face" x="5" y="5" width="38" height="38" rx="8" />}
                  </svg>
                  <strong>{value}</strong>
                </span>
              );
            })}
          </div>
          <div className="dice-cast-label" style={{ "--cast-label-delay": `${cast.settleMs}ms` } as CSSProperties}>
            {cast.highlight && <em>{cast.highlight === "crit" ? t("Natural 20") : t("Natural 1")}</em>}
            <strong>{formatNumber(cast.total)}</strong>
            <span>{cast.label === cast.formula ? cast.formula : `${cast.label} · ${cast.formula}`}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function KeyboardShortcutDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { mounted, closing } = useInterfacePresence(open);
  const dialogRef = useModalAccessibility<HTMLDivElement>(onClose, { enabled: open });
  if (!mounted) return null;
  return (
    <div className={closing ? "modal-backdrop interface-exiting" : "modal-backdrop"} inert={closing} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div ref={dialogRef} className="modal-dialog shortcut-overlay" role="dialog" aria-modal={closing ? undefined : true} aria-label={t("Keyboard shortcuts")} tabIndex={-1}>
        <div className="operator-heading">
          <div className="section-title">{t("Keyboard Shortcuts")}</div>
          <button className="icon-button" type="button" aria-label={t("Close keyboard shortcuts")} onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="shortcut-grid">
          {keyboardShortcutRows.map((row) => (
            <div className="shortcut-row" key={row.keys}>
              <kbd>{row.keys}</kbd>
              <span>{t(row.label)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ToastStack(props: { toasts: ReadonlyArray<{ id: number; text: string; tone: "info" | "error"; action?: { label: string; run(): void } }>; onDismiss(id: number): void }) {
  const leaving = useLeavingInterfaceItems(props.toasts);
  if (props.toasts.length === 0 && leaving.length === 0) return null;
  return (
    <div className="toast-stack">
      {[...props.toasts.map((toast) => ({ toast, closing: false })), ...leaving.map((toast) => ({ toast, closing: true }))].map(({ toast, closing }) => (
        <div className={`toast toast-${toast.tone}${closing ? " interface-exiting" : ""}`} inert={closing} key={toast.id}>
          <span>{toast.text}</span>
          {toast.action && (
            <button className="ghost-button small toast-action" type="button" onClick={() => { toast.action!.run(); props.onDismiss(toast.id); }}>
              {toast.action.label}
            </button>
          )}
          <button className="icon-button" type="button" aria-label={t("Dismiss notification")} onClick={() => props.onDismiss(toast.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function RealtimeSyncGuard() {
  return (
    <div className="realtime-sync-guard" role="status" aria-live="assertive" aria-label={t("Refreshing shared table state")}>
      <RefreshCw size={18} aria-hidden="true" />
      <div>
        <strong>{t("Syncing the table")}</strong>
        <span>{t("Refreshing authoritative campaign state before play resumes.")}</span>
      </div>
    </div>
  );
}
