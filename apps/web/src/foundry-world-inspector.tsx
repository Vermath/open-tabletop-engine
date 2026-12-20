import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { FoundryDraft, FoundryScene, MapAsset, RollableTableInput } from "@open-tabletop/core";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { apiMapImageBlob } from "./api.js";
import { foundryDraftName, foundrySummary, type FoundryCandidate, type FoundryEdits } from "./foundry-world-review.js";
import type { WorldChoices } from "./foundry-world-source.js";
import { counted } from "./foundry-world-status.js";
import { UniversalVttPreview } from "./universal-vtt-preview.js";

export const documentLabels = { scene: "Scene", actor: "Actor", item: "Item", journal: "Journal", rollable_table: "Roll table" };

function SceneSketch({ scene, name, asset }: { scene: FoundryScene; name: string; asset?: MapAsset }) {
  const [picture, setPicture] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!asset) return;
    setPicture(undefined);
    setFailed(false);
    // Only the campaign's authorized image endpoint is read. No source URLs.
    const controller = new AbortController();
    let url: string | undefined;
    void apiMapImageBlob(asset, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setPicture(url);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset?.id, asset?.updatedAt]);
  return <>
    <UniversalVttPreview review={{ sourceFileName: name, previewUrl: picture }} layout={{ ...scene, settings: { ...scene, rotation: 0 } }}>
      {scene.tiles.map((tile, index) => <rect key={index} x={tile.x} y={tile.y} width={tile.width} height={tile.height}
        fill="var(--accent)" fillOpacity=".2" stroke="var(--brass)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />)}
      {scene.tokens.map((token, index) => <ellipse key={index} cx={token.x + token.width / 2} cy={token.y + token.height / 2}
        rx={token.width / 2} ry={token.height / 2} fill={token.disposition === "hostile" ? "var(--red)" : "var(--turn-next)"}
        stroke="var(--paper)" fillOpacity={token.hidden ? .2 : .8} strokeDasharray={token.hidden ? "3 2" : undefined} vectorEffect="non-scaling-stroke">
        <title>{token.name}</title>
      </ellipse>)}
    </UniversalVttPreview>
    <p>{scene.gridSize} px · {scene.gridType} · {scene.visibilityMode === "dynamic" ? "Dynamic lighting" : "Authored fog"} · {counted(scene.tiles.length, "tile")}</p>
    <p>{picture ? "Map linked." : failed ? "Map preview unavailable. Check the image in Artwork." : asset ? "Loading map…" : "No background image."} Circles show tokens. Dashed boxes show image tiles.</p>
  </>;
}

const layers = [["subtractPadding", "Subtract padding"], ["walls", "Walls"], ["lights", "Lights"], ["tiles", "Tiles"], ["tokens", "Tokens"]] as const;

interface InspectorProps {
  row: FoundryCandidate;
  assets?: MapAsset[];
  conflict?: string;
  choices: WorldChoices;
  setChoices(value: WorldChoices): void;
  edits: FoundryEdits;
  setEdits(value: FoundryEdits): void;
}

export function FoundryRecordInspector({ row, conflict, choices, setChoices, edits, setEdits, assets }: InspectorProps) {
  const draft = row.document;
  const name = foundryDraftName(row, edits);
  return <section className="foundry-inspector" aria-label="Selected document">
    <small>{documentLabels[row.kind]} · {row.origin}</small>
    <label className="foundry-field">
      <span>Import as</span>
      <input aria-label="Imported document name" disabled={!draft} value={name} aria-invalid={Boolean(conflict)}
        maxLength={row.kind === "rollable_table" ? 100 : 160}
        onChange={(event) => setEdits({ ...edits, names: new Map(edits.names).set(row.index, event.target.value) })} />
    </label>
    {(conflict || row.error) && <p role="alert">{conflict || row.error}</p>}
    {row.kind === "scene" && <div className="foundry-settings">
      <strong>For all selected scenes</strong>
      <div className="foundry-line">
        {layers.map(([key, label]) => <label key={key} className="foundry-check">
          <input type="checkbox" checked={choices[key]} onChange={(event) => setChoices({ ...choices, [key]: event.target.checked })} />{label}
        </label>)}
      </div>
    </div>}
    {draft && <div className="foundry-facts">
      <strong>{foundrySummary(draft)}</strong>
      {draft.kind === "scene" && <SceneSketch key={draft.data.backgroundAssetId ?? ""} scene={draft.data} name={name || row.name}
        asset={assets?.find((asset) => asset.id === draft.data.backgroundAssetId)} />}
      {draft.kind === "journal" && <p className="foundry-body-copy">{draft.data.body}</p>}
      {draft.kind === "actor" && <ActorDetails draft={draft} row={row} edits={edits} setEdits={setEdits} />}
      {draft.kind === "item" && <>
        <p>{[
          draft.data.equipped && "Equipped", draft.data.prepared && "Prepared",
          draft.data.weight !== undefined && draft.data.weight + " lb",
          draft.data.priceGp !== undefined && draft.data.priceGp + " gp",
        ].filter(Boolean).join(" · ")}</p>
        {draft.data.description && <p className="foundry-body-copy">{draft.data.description}</p>}
      </>}
      {draft.kind === "rollable_table" && <>
        <label className="foundry-field">
          <span>Table category</span>
          <select value={edits.categories.get(row.index) ?? draft.data.category} onChange={(event) =>
            setEdits({ ...edits, categories: new Map(edits.categories).set(row.index, event.target.value as RollableTableInput["category"]) })}>
            <option value="rumor">Rumor</option><option value="encounter">Encounter</option><option value="loot">Loot</option>
          </select>
        </label>
        <table><thead><tr><th>Result</th><th>Weight</th></tr></thead>
          <tbody>{draft.data.entries.map((entry, index) => <tr key={index}><td>{entry.text}</td><td>{entry.weight}</td></tr>)}</tbody>
        </table>
      </>}
    </div>}
    {row.notes.warnings.size > 0 && <aside className="foundry-warnings">
      <strong className="foundry-line"><AlertTriangle size={15} aria-hidden="true" /> Check before importing</strong>
      <ul>{[...row.notes.warnings].map((message) => <li key={message}>{message}</li>)}</ul>
    </aside>}
    {row.notes.unsupported.size > 0 && <details>
      <summary>Fields omitted ({row.notes.unsupported.size})</summary>
      <p className="foundry-paths">{[...row.notes.unsupported].sort().join(" · ")}</p>
    </details>}
  </section>;
}

function ActorDetails({ draft, row, edits, setEdits }: Pick<InspectorProps, "row" | "edits" | "setEdits"> & {
  draft: Extract<FoundryDraft, { kind: "actor" }>;
}) {
  const actor = draft.data;
  const skipped = edits.omittedItems.get(row.index) ?? new Set<number>();
  function include(index: number, include: boolean) {
    const next = new Set(skipped);
    if (include) next.delete(index);
    else next.add(index);
    setEdits({ ...edits, omittedItems: new Map(edits.omittedItems).set(row.index, next) });
  }
  return <>
    <p>{[actor.level && "Level " + actor.level, actor.species, actor.class, actor.armorClass && "AC " + actor.armorClass, actor.speed && actor.speed + " ft"].filter(Boolean).join(" · ")}</p>
    <dl className="foundry-abilities">
      {dnd5eAbilities.map((key) =>
        <div key={key}><dt>{key.slice(0, 3).toUpperCase()}</dt><dd>{actor.attributes[key as keyof typeof actor.attributes] ?? 10}</dd></div>)}
    </dl>
    {actor.hitDice && <p>Hit dice · {actor.hitDice.current}/{actor.hitDice.max} {actor.hitDice.size}</p>}
    {actor.saveProficiencies && <p>Saving throws · {actor.saveProficiencies.join(", ")}</p>}
    {actor.skillProficiencies && <p>Skills · {actor.skillProficiencies.join(", ")}</p>}
    {actor.skillExpertise && <p>Expertise · {actor.skillExpertise.join(", ")}</p>}
    {actor.currency && <p>Coins · {Object.entries(actor.currency).map(([unit, amount]) => amount + " " + unit).join(" · ")}</p>}
    {actor.spellSlots && <p>Slots · {Object.entries(actor.spellSlots).map(([slot, pool]) => slot + " " + pool.current + "/" + pool.max).join(" · ")}</p>}
    {actor.items.length > 0 && <div className="foundry-embedded">
      <strong>Bring with actor ({actor.items.length - skipped.size})</strong>
      {actor.items.map((item, index) => <label key={index} className="foundry-check">
        <input type="checkbox" checked={!skipped.has(index)} aria-label={"Include " + item.name} onChange={(event) => include(index, event.target.checked)} />
        <span>{item.name} × {item.quantity} <small>{item.type}{item.equipped ? " · equipped" : ""}{item.prepared ? " · prepared" : ""}</small></span>
      </label>)}
    </div>}
    {actor.notes && <p className="foundry-body-copy">{actor.notes}</p>}
  </>;
}
