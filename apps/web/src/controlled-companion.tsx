import type { DndControlledCreatureActionHandoff, Scene, Token } from "@open-tabletop/core";
import type { LifecycleDraft } from "./controlled-creatures-panel.js";

type Form = NonNullable<DndControlledCreatureActionHandoff["forms"]>[number];
type Data = Record<string, unknown>;

function record(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}

function block(data: Data) {
  return record(record(data.monster).statBlock);
}

export function companionChoice(forms: Form[], draft: LifecycleDraft) {
  const selected = record(draft.actorData.dnd5eCompanion).formId;
  return forms.find((form) => form.id === selected);
}

export function chooseCompanion(form: Form, type: string, name: string): Partial<LifecycleDraft> {
  const actorData = structuredClone(form.data);
  block(actorData).creatureType = form.types.includes(type) ? type : form.types[0];
  const hp = record(actorData.hp);
  return { actorData, hpCurrent: Number(hp.current), hpMax: Number(hp.max), name };
}

/** This is editable chat text. It carries no token, raw sheet data or prepared-action credentials. */
export function companionRequest(caster: string, action: string, draft: LifecycleDraft, form?: Form, payment?: string) {
  const clean = (text: string) => text.replace(/[\[\]\r\n]/g, " ").trim().slice(0, 120);
  const spirit = form && form.types.length > 1 ? String(block(draft.actorData).creatureType) + " " : "";
  const choice = form ? " (" + clean(spirit + form.name) + ")" : "";
  return "Please review " + clean(action) + " on " + clean(caster) + "’s sheet and place " +
    (clean(draft.name) || "a companion") + choice + (payment ? " · " + clean(payment) : "") + ". I haven’t spent this action.";
}

/** Offer a square, never commit a placement. The GM still reviews terrain, range and the actual spell. */
export function adjacentPlacement(scene: Scene, tokens: Token[], sourceId: string, size: number) {
  if (scene.gridType !== "square" || !(size > 0)) return;
  const occupied = tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const casters = occupied.filter((token) => token.actorId === sourceId);
  const caster = casters[0];
  if (!caster || casters.length !== 1) return;
  const { x, y, width, height } = caster;
  const positions = [
    [x + width, y], [x - size, y], [x, y + height], [x, y - size],
    [x + width, y + height], [x + width, y - size], [x - size, y + height], [x - size, y - size],
  ] as const;
  for (const [tokenX, tokenY] of positions) {
    if (tokenX < 0 || tokenY < 0 || tokenX + size > scene.width || tokenY + size > scene.height) continue;
    if (occupied.some((other) => tokenX < other.x + other.width && tokenX + size > other.x &&
      tokenY < other.y + other.height && tokenY + size > other.y)) continue;
    return { sceneId: scene.id, tokenX, tokenY, tokenSize: size };
  }
}

export function CompanionFields({ forms, draft, change }: {
  forms: Form[];
  draft: LifecycleDraft;
  change(patch: Partial<LifecycleDraft>): void;
}) {
  const form = companionChoice(forms, draft);
  const stats = block(draft.actorData);
  const type = String(stats.creatureType ?? "");
  const showStats = form && form.types.includes(type);
  const attacks = Array.isArray(stats.actions) ? stats.actions.map(record) : [];
  const senses = Array.isArray(stats.senses) ? stats.senses.join(", ") : "";
  return <section className="proposal-card" aria-label="Companion form review">
    <div className="form-grid two-column">
      <label className="compact-field"><span>Companion form</span>
        <select value={form?.id ?? ""} onChange={(event) => {
          const next = forms.find((candidate) => candidate.id === event.target.value);
          if (!next) return;
          change(chooseCompanion(next, type, draft.name && draft.name !== form?.name ? draft.name : next.name));
        }}>
          {!form && <option value="">Choose a form</option>}
          {forms.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      {form && form.types.length > 1 && <label className="compact-field"><span>Spirit type</span>
        <select value={type} onChange={(event) => change(chooseCompanion(form, event.target.value, draft.name))}>
          {form.types.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>}
      <label className="compact-field"><span>Companion name</span>
        <input required value={draft.name} onChange={(event) => change({ name: event.target.value })} />
      </label>
    </div>
    {showStats && <>
      <strong>{String(stats.size)} {type} · AC {String(stats.armorClass)} · {draft.hpMax} HP</strong>
      <small>{String(stats.speed)} · {senses}</small>
      {attacks.map((row) => <p key={String(row.name)}>{String(row.name)}{row.range ? " · " + String(row.range) : ""} · {typeof row.attackBonus === "number"
        ? (row.attackBonus >= 0 ? "+" : "") + row.attackBonus + " to hit"
        : row.save ? String(record(row.save).ability) + " save DC " + String(record(row.save).dc) + (record(row.save).success === "half" ? " for half" : "") : String(row.summary ?? "")}{row.damageFormula
        ? " · " + String(row.damageFormula) + " " + String(row.damageType ?? "") : ""}</p>)}
      <p>{form.summary}</p>
    </>}
  </section>;
}
