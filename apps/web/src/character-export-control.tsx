import { useEffect, useRef, useState } from "react";
import { Download, FileJson } from "lucide-react";
import type { CharacterExport } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { apiGet, type Snapshot } from "./api.js";
import { blankCanvasDemoCampaignId } from "./blank-canvas-demo.js";
import { errorMessage } from "./sheet-format.js";
import { canExportCharacter } from "./actor-rails.js";
import { usePaletteTarget } from "./palette-launch.js";

export function CharacterExportControl({ actor, userId, members }: {
  actor: Actor;
  userId: string;
  members: Snapshot["members"];
}) {
  const request = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const permissions = members.find((member) => member.userId === userId && member.campaignId === actor.campaignId && member.active)?.permissions;
  const canExport = actor.campaignId !== blankCanvasDemoCampaignId && canExportCharacter(actor, userId, permissions);
  const disclosure = useRef<HTMLDetailsElement>(null);
  usePaletteTarget("sheet-export", canExport, () => {
    if (!disclosure.current) return;
    disclosure.current.open = true;
    disclosure.current.querySelector("summary")?.focus();
  });
  useEffect(() => () => request.current?.abort(), [actor.id, actor.campaignId, canExport, userId]);
  if (!canExport) return null;

  async function save() {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const [result, { downloadCharacterFile }] = await Promise.all([
        apiGet<CharacterExport>(`/api/v1/campaigns/${encodeURIComponent(actor.campaignId)}/systems/${encodeURIComponent(actor.systemId)}/actors/${encodeURIComponent(actor.id)}/character-export`, { signal: controller.signal }),
        import("./character-file.js")
      ]);
      if (controller.signal.aborted) return;
      downloadCharacterFile(result.file);
      setNotice(["Download started. In another game, use Import character in Party.", ...result.warnings].join(" "));
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error));
    } finally {
      if (request.current === controller) setBusy(false);
    }
  }

  return (
    <details className="actor-offline-sheet" ref={disclosure}>
      <summary><FileJson size={15} aria-hidden="true" /> Export character</summary>
      <p>Take this character to another game. The file contains private stats, conditions and catalog references. Keep it safe.</p>
      <p>Notes, portraits, ownership, rulings and custom items stay here. Check the new sheet before play.</p>
      <div><button className="ghost-button small" type="button" disabled={busy} onClick={() => void save()}>
        <Download size={14} /> {busy ? "Preparing…" : error ? "Retry download" : "Download character JSON"}
      </button></div>
      {error && <p role="alert">{error}</p>}
      <span role="status">{notice}</span>
    </details>
  );
}
