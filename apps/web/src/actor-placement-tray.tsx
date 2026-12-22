import type { Actor } from "@open-tabletop/core";
import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import { formatNumber } from "./sheet-format.js";
import { startActorDrag } from "./token-drag.js";
import { t } from "./i18n.js";

export function filterActorPlacementActors(actors: Actor[], search: string): Actor[] {
  const normalizedSearch = search.trim().toLocaleLowerCase();
  return actors.filter((actor) => !normalizedSearch || actor.name.toLocaleLowerCase().includes(normalizedSearch));
}

export function ActorPlacementTray({
  actors,
  search,
  canCreateToken,
  onSearchChange,
  onPlaceActor,
}: {
  actors: Actor[];
  search: string;
  canCreateToken: boolean;
  onSearchChange(value: string): void;
  onPlaceActor(actor: Actor): void;
}) {
  const [open, setOpen] = useState(Boolean(search.trim()));
  useEffect(() => {
    if (search.trim()) setOpen(true);
  }, [search]);
  const placeableActors = filterActorPlacementActors(actors, search);
  return (
    <details className="operator-section placement-tray placement-tray-disclosure" aria-label={t("Actor placement tray")} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span><Users size={14} aria-hidden="true" /> {t("Place actors")}</span>
        <span className="placement-tray-count">{formatNumber(actors.length)}</span>
      </summary>
      <div className="placement-tray-body">
      <label>
        <span>{t("Search actors")}</span>
        <input aria-label={t("Search actors to place")} value={search} placeholder={t("Character or NPC")} onChange={(event) => onSearchChange(event.target.value)} />
      </label>
      <p className="admin-status" role="status">{t("Showing {0} of {1} actors.", formatNumber(placeableActors.length), formatNumber(actors.length))}</p>
      <div className="placement-list">
        {placeableActors.length === 0 && <span className="empty-state compact">{t("No actors match this search.")}</span>}
        {placeableActors.map((actor) => (
          <button
            className="placement-chip"
            key={actor.id}
            type="button"
            draggable={canCreateToken}
            aria-label={t("Place {0} actor on scene", actor.name)}
            title={canCreateToken ? t("Click to place in the party staging area, or drag to an exact board position") : t("Requires token.create")}
            disabled={!canCreateToken}
            onClick={() => onPlaceActor(actor)}
            onDragStart={(event) => startActorDrag(event.dataTransfer, actor)}
          >
            <Users size={14} />
            <span>{actor.name}</span>
          </button>
        ))}
      </div>
      </div>
    </details>
  );
}
