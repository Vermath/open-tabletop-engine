import { browserUuid } from "./browser-uuid.js";
import { MapPinPlus } from "lucide-react";
import { t } from "./i18n.js";
import type { CompendiumCatalogEntry } from "@open-tabletop/core";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { setTokenDropPreview, writeTokenDropData } from "./token-drag.js";

export function isPlaceableMonster(entry: CompendiumCatalogEntry): boolean {
  return entry.type === "monster" && entry.provenance.systemId === "dnd-5e-srd" &&
    (entry.id.startsWith("srd-monster:") || (entry.id.startsWith("campaign-item:") && entry.data.customContentKind === "monster" && entry.data.builderSchemaVersion === "1.0.0"));
}

export function MonsterPlacementButton({ entry, sceneId, compact, onPlace }: {
  entry: CompendiumCatalogEntry; sceneId?: string; compact?: boolean; onPlace?(entryId: string, attemptId: string): Promise<void>;
}) {
  const action = useRetryableAction(sceneId);
  const enabled = Boolean(sceneId && onPlace && action.operation?.kind !== "pending");
  return <>
    <button type="button" className={compact ? "icon-button" : "primary-button"} disabled={!enabled} draggable={enabled}
      aria-label={t("Place {0} on map", entry.name)}
      title={enabled ? t("Place at the center of the map, or drag to a spot") : t("Open a scene you can add tokens to first")}
      onClick={() => {
        if (!enabled) return;
        const attemptId = browserUuid();
        void action.runAction("Place " + entry.name, () => onPlace!(entry.id, attemptId));
      }}
      onDragStart={(event) => {
        if (!enabled) return;
        writeTokenDropData(event.dataTransfer, { type: "monster", id: entry.id, name: entry.name, attemptId: browserUuid() });
        setTokenDropPreview(event.dataTransfer, entry.name);
      }}><MapPinPlus size={16} aria-hidden="true" />{!compact && t("Place on map")}</button>
    <RetryableActionNotice operation={action.operation} onRetry={action.retryAction} onDismiss={action.clearAction} />
  </>;
}
