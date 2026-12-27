import { Swords, Upload, UserPlus } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { ActorRailList } from "./actor-rail-list.js";
import { t } from "./i18n.js";
import { RailToggle, type RailLayout } from "./rail-layout.js";
import { formatNumber } from "./sheet-format.js";
import { EmptyState } from "./workspace-states.js";

interface TableRosterProps {
  layout: RailLayout;
  controls: ComponentProps<typeof ActorRailList>;
  planButton: ReactNode;
  onCreate?: () => void;
  onImport?: () => void;
  onBrowse: () => void;
}

function actorCount(count: number) {
  return t(count === 1 ? "{0} actor" : "{0} actors", formatNumber(count));
}

/** Keep a single, stable drag/drop target per actor when the roster is pinned or folded. */
export function TableRoster({ layout, controls, planButton, onCreate, onImport, onBrowse }: TableRosterProps) {
  const { partyActors, adversaryActors } = controls.roster;
  return <div id="workspace-sidebar" className="table-roster">
    <div className="roster-actions">
      <RailToggle layout={layout} />
      {planButton}
      {onImport && <button className="icon-button" type="button" aria-label={t("Import character")} title={t("Import character")} onClick={onImport}>
        <Upload size={16} aria-hidden="true" />
      </button>}
      {onCreate && <button className="icon-button" type="button" aria-label={t("Open character creator")} title={t("Create a character")} onClick={onCreate}>
        <UserPlus size={16} aria-hidden="true" />
      </button>}
    </div>
    <section className="party-rail" aria-label={t("Party")}>
      <div className="operator-heading">
        <div className="section-title">{t("Party")}</div>
        <span>{actorCount(partyActors.length)}</span>
      </div>
      <ActorRailList {...controls}>
        <div className="party-empty-state">
          <p className="account-summary">{t("No party actors yet.")}</p>
          {onCreate && <button className="ghost-button small" type="button" aria-label={t("Open character creator from party rail")} onClick={onCreate}>
            <UserPlus size={14} /> {t("Open character creator")}
          </button>}
        </div>
      </ActorRailList>
    </section>
    <section className="party-rail adversary-rail" aria-label={t("Adversaries")}>
      <div className="operator-heading">
        <div className="section-title">{t("Adversaries")}</div>
        <span>{actorCount(adversaryActors.length)}</span>
      </div>
      <ActorRailList {...controls} adversaries>
        <EmptyState icon={<Swords size={17} />} text={onCreate ? "No adversaries yet." : "No visible adversaries."}
          action={onCreate ? { label: "Add from compendium", run: onBrowse } : undefined} />
      </ActorRailList>
    </section>
  </div>;
}
