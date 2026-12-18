import type { CoverLevel, Scene, Token } from "@open-tabletop/core";
import { useRef, useState } from "react";
import { FireControl, type Reviewer } from "./control.js";
import { coverLevelLabel, sceneCoverOverrideBetween } from "./ruling.js";

export interface Ruling {
  sourceTokenId: string;
  targetTokenId: string;
  level: CoverLevel;
  note?: string;
}

interface Props {
  scene: Scene;
  tokens: Token[];
  selected?: string;
  reviewer?: Reviewer;
  busy: boolean;
  save?(draft: Ruling): void;
  remove?(id: string): void;
}

/** Keep the pair distinct from the movement source. A cover check must
 * never change which token a reviewed ruler move would affect. */
export function CoverRulings({ scene, tokens, selected, reviewer, busy, save, remove }: Props) {
  const level = useRef<HTMLSelectElement>(null);
  const [pair, setPair] = useState(() => {
    const source = tokens.find((t) => t.id === selected)?.id ?? tokens[0]?.id;
    const marked = reviewer && tokens.find((t) => t.id !== source && t.targetedByUserIds?.includes(reviewer.userId));
    return { source, target: marked?.id };
  });
  const source = tokens.find((token) => token.id === pair.source)?.id ?? tokens[0]?.id;
  const targets = tokens.filter((token) => token.id !== source);
  const target = targets.find((token) => token.id === pair.target)?.id ?? targets[0]?.id;
  const existing = sceneCoverOverrideBetween(scene, source, target);
  const name = (id: string) => tokens.find((token) => token.id === id)?.name ?? "Unavailable";
  return <section aria-label="Manual cover rulings">
    <h3>Cover</h3>
    {reviewer && <FireControl key={reviewer.userId} reviewer={reviewer} scene={scene} tokens={tokens}
      disabled={busy || !source || !target}
      request={{ kind: "pair", source: source ?? "", target: target ?? "", choose: save && ((source, target) => {
        setPair({ source, target });
        requestAnimationFrame(() => level.current?.focus());
      }) }} />}
    {save ? <p>Saved rulings and notes are shared with players who can see both figures.</p>
      : !reviewer && <p>The GM decides cover for this pair and no geometry is inferred.</p>}
    {save && <form className="tactical-grid-form" onSubmit={(event) => {
      event.preventDefault();
      if (busy || !source || !target) return;
      const fields = new FormData(event.currentTarget);
      save({ sourceTokenId: source, targetTokenId: target, level: fields.get("level") as CoverLevel,
        note: String(fields.get("note") ?? "").trim() });
    }}>
      <label><span>Source</span><select value={source ?? ""} disabled={busy} onChange={(e) =>
        setPair({ source: e.target.value, target: e.target.value === target ? source : target })}>
        {tokens.map((token) => <option key={token.id} value={token.id}>{token.name}</option>)}
      </select></label>
      <label><span>Target</span><select value={target ?? ""} disabled={busy} onChange={(e) => setPair({ source, target: e.target.value })}>
        {targets.map((token) => <option key={token.id} value={token.id}>{token.name}</option>)}
      </select></label>
      <div className="tactical-grid-form" key={JSON.stringify([source, target, existing?.updatedAt])}>
        <label><span>Cover</span><select name="level" ref={level} defaultValue={existing?.level ?? "half"} disabled={busy}>
          <option value="none">None</option><option value="half">Half</option>
          <option value="three_quarters">Three-quarters</option><option value="total">Total</option>
        </select></label>
        <label className="tactical-note"><span>Note</span><input name="note" maxLength={500} defaultValue={existing?.note ?? ""} disabled={busy} /></label>
      </div>
      <button className="ghost-button small" type="submit" disabled={busy || !target}>Save ruling</button>
    </form>}
    <ul className="tactical-aid-list">{scene.coverOverrides?.map((cover) => (
      <li key={cover.id}>
        <span>{name(cover.sourceTokenId)} → {name(cover.targetTokenId)} · {coverLevelLabel(cover.level)}{cover.note && " — " + cover.note}</span>
        {remove && <button className="ghost-button small" type="button" disabled={busy} onClick={() => remove(cover.id)}>Delete</button>}
      </li>))}
    </ul>
  </section>;
}
