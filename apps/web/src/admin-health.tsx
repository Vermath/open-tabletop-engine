import { t } from "./i18n.js";
import { Check, ChevronRight, Lightbulb, TriangleAlert } from "lucide-react";
import { adminReason, type AdminReason } from "./admin-reasons.js";

export const adminAreas = [
  { id: "health", label: "Server health" },
  { id: "people", label: "People & sign-in" },
  { id: "storage", label: "Storage & backups" },
  { id: "work", label: "Background work" },
  { id: "content", label: "Maps & rules" },
  { id: "ai", label: "AI" },
  { id: "plugins", label: "Plugins" },
  { id: "log", label: "Activity log" }
] as const;
export type AdminArea = typeof adminAreas[number]["id"];

export interface AdminCheck {
  label: string;
  area: Exclude<AdminArea, "health">;
  loaded: boolean;
  /** Warning codes from the server. */
  codes: readonly string[];
  /** One line about what was checked, for when nothing is wrong. */
  summary: string;
}

type Finding = AdminReason & { area: AdminCheck["area"]; key: string };

/** One line per problem. The same problem reported by two checks is still one problem. */
export function adminFindings(checks: readonly AdminCheck[]): Finding[] {
  const found = new Map<string, Finding>();
  for (const check of checks) for (const code of check.codes) {
    const reason = adminReason(code), key = check.area + ":" + reason.title;
    if (!found.has(key)) found.set(key, { ...reason, area: check.area, key });
  }
  return [...found.values()];
}

function areaLabel(id: AdminArea) { return adminAreas.find((area) => area.id === id)!.label; }

export function AdminHealth({ checks, onOpen }: { checks: readonly AdminCheck[]; onOpen(area: AdminArea): void }) {
  const findings = adminFindings(checks);
  const problems = findings.filter((item) => !item.optional), notes = findings.filter((item) => item.optional);
  const missing = checks.filter((check) => !check.loaded), healthy = checks.filter((check) => check.loaded && check.codes.length === 0);
  const list = (items: Finding[]) => <ul className="admin-findings">
    {items.map((item) => <li key={item.key} data-optional={item.optional}>
      {item.optional ? <Lightbulb size={18} aria-hidden="true" /> : <TriangleAlert size={18} aria-hidden="true" />}
      <div><strong>{item.title}</strong><p>{item.fix}</p></div>
      <button className="ghost-button small" type="button" onClick={() => onOpen(item.area)}>{areaLabel(item.area)} <ChevronRight size={14} aria-hidden="true" /></button>
    </li>)}
  </ul>;
  return <section className="admin-health" aria-label="Server health">
    <header data-state={problems.length ? "attention" : missing.length ? "unknown" : "good"}>
      {problems.length || missing.length ? <TriangleAlert size={26} aria-hidden="true" /> : <Check size={26} aria-hidden="true" />}
      <div>
        <h3>{problems.length === 1 ? "One thing needs attention" : problems.length ? `${problems.length} things need attention` : missing.length ? "Some checks did not load" : "Your server is in good shape"}</h3>
        <p>{missing.length ? `Not checked: ${missing.map((check) => check.label).join(", ")}. Refresh to try again.` : problems.length ? "Everything else is working." : "Nothing needs fixing right now."}</p>
      </div>
    </header>
    {problems.length > 0 && list(problems)}
    {notes.length > 0 && <details className="admin-notes"><summary>Good to know <span>{notes.length}</span></summary>{list(notes)}</details>}
    {healthy.length > 0 && <>
      <h4>Working well</h4>
      <ul className="admin-healthy">{healthy.map((check) => <li key={check.label}><Check size={16} aria-hidden="true" /><strong>{check.label}</strong><span>{check.summary}</span></li>)}</ul>
    </>}
  </section>;
}

export function AdminAreaTabs({ area, checks, onSelect }: { area: AdminArea; checks: readonly AdminCheck[]; onSelect(area: AdminArea): void }) {
  const attention = new Set(adminFindings(checks).filter((item) => !item.optional).map((item) => item.area));
  return <nav className="admin-areas" aria-label={t("Server areas")}>
    <label className="admin-area-picker">
      {t("Server area")}
      <select value={area} onChange={event => onSelect(event.target.value as AdminArea)}>
        {adminAreas.map(({ id, label }) => <option key={id} value={id}>
          {t(label)}{id !== "health" && attention.has(id) ? " · " + t("Needs attention") : ""}
        </option>)}
      </select>
    </label>
    {adminAreas.map(({ id, label }) => <button key={id} type="button" aria-current={area === id ? "page" : undefined} onClick={() => onSelect(id)}>
      {t(label)}{id !== "health" && attention.has(id) && <i title={t("Needs attention")}><span className="sr-only">{t(", needs attention")}</span></i>}
    </button>)}
  </nav>;
}
