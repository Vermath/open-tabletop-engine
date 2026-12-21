import type { AdvancementCantrips, AdvancementWizardBook } from "@open-tabletop/api-contracts/character-progression";
import { useState, type RefObject } from "react";
import { formatNumber, prettyOriginId, titleCaseLabel } from "./sheet-format.js";

export type AdvancementSpellAcquisitionMode = "prepared-class-level" | "prepared-long-rest" | "spellbook";

export interface AdvancementEligibleSpell {
  id: string;
  name: string;
  level: number;
  school?: string;
  ritual: boolean;
  classes: string[];
  source: string;
}

export interface AdvancementSpellPathInfo {
  className: string;
  nextClassLevel: number;
  spellcastingAbility: "intelligence" | "wisdom" | "charisma";
  acquisitionMode: AdvancementSpellAcquisitionMode;
  maxSpellLevel: number;
  preparedSpellCapacity: number;
  spellbookAdditions: number;
  cantrips?: AdvancementCantrips;
  wizardBook?: AdvancementWizardBook;
  currentPreparedSpellIds?: string[];
  alwaysPreparedSpellIds?: string[];
  replacementLimit?: number;
  eligibleSpells: AdvancementEligibleSpell[];
}

export interface AdvancementSpellSelectionStatus {
  complete: boolean;
  preparedCount: number;
  preparedRequired: number;
  spellbookAdditionCount: number;
  spellbookAdditionsRequired: number;
  error?: string;
}

const normalizedSpellIds = (values: string[]): string[] => [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))];

export function advancementSpellPathFor(paths: AdvancementSpellPathInfo[], className: string, nextClassLevel?: number): AdvancementSpellPathInfo | undefined {
  if (!className || !nextClassLevel) return undefined;
  return paths.find((path) => path.className.toLowerCase() === className.trim().toLowerCase() && path.nextClassLevel === nextClassLevel);
}

export function advancementSpellPathKey(path: Pick<AdvancementSpellPathInfo, "className" | "nextClassLevel">): string {
  return `${path.className.trim().toLowerCase()}:${path.nextClassLevel}`;
}

function previousChoices(path: AdvancementSpellPathInfo, alwaysPrepared: Set<string>) {
  return normalizedSpellIds(path.currentPreparedSpellIds ?? []).filter((spellId) => !alwaysPrepared.has(spellId));
}

export function advancementSpellSelectionStatus(
  path: AdvancementSpellPathInfo | undefined,
  preparedSpellIds: string[],
  wizardSpellbookAdditions: string[],
  existingSpellbookIds: string[] = [],
  alwaysPreparedSpellIds: string[] = [],
  newCantripIds: string[] = [],
  recoveryIds: string[] = []
): AdvancementSpellSelectionStatus {
  if (!path) return { complete: true, preparedCount: 0, preparedRequired: 0, spellbookAdditionCount: 0, spellbookAdditionsRequired: 0 };
  const prepared = normalizedSpellIds(preparedSpellIds);
  const additions = normalizedSpellIds(wizardSpellbookAdditions);
  const existingBook = new Set(normalizedSpellIds(path.wizardBook?.spellIds ?? existingSpellbookIds));
  const restored = normalizedSpellIds(recoveryIds);
  const repair = path.wizardBook?.recovery;
  const alwaysPrepared = new Set(normalizedSpellIds([...alwaysPreparedSpellIds, ...(path.alwaysPreparedSpellIds ?? [])]));
  const eligible = new Set(path.eligibleSpells.map((spell) => spell.id.trim().toLowerCase()));
  let error: string | undefined;
  const cantrips = normalizedSpellIds(newCantripIds);
  if (path.wizardBook?.issue) error = path.wizardBook.issue;
  else if (restored.length !== recoveryIds.length) error = "Restored spells cannot repeat or be blank.";
  else if (repair && restored.length !== repair.count) error = `Restore ${repair.count} missing Wizard spell${repair.count === 1 ? "" : "s"} first.`;
  else if (restored.some((id) => !repair || existingBook.has(id) || alwaysPrepared.has(id) || additions.includes(id) ||
    !path.eligibleSpells.some((spell) => spell.id === id && spell.level <= repair.maxSpellLevel))) {
    error = "Restore different Wizard spells that were available before this level.";
  } else if (newCantripIds.length && (!path.cantrips || cantrips.some((id) => !path.cantrips!.options.some((entry) => entry.id === id)))) {
    error = "Choose available cantrips from this class.";
  } else if (newCantripIds.length && (cantrips.length !== newCantripIds.length || cantrips.length !== path.cantrips?.additions)) {
    error = `Choose exactly ${path.cantrips!.additions} new ${path.className} cantrips or leave them all clear.`;
  } else if (prepared.length !== preparedSpellIds.length) error = "Prepared-spell choices cannot repeat or be blank.";
  else if (additions.length !== wizardSpellbookAdditions.length) error = "Wizard spellbook additions cannot repeat or be blank.";
  else if (path.spellbookAdditions !== additions.length) error = `Choose exactly ${formatNumber(path.spellbookAdditions)} new ${path.className} spellbook spell${path.spellbookAdditions === 1 ? "" : "s"}.`;
  else if (additions.some((spellId) => !eligible.has(spellId))) error = "Choose spellbook additions from the eligible class-spell list.";
  else if (additions.some((spellId) => existingBook.has(spellId))) error = "Choose only spells that are not already in this Wizard's spellbook.";
  else if (prepared.length !== path.preparedSpellCapacity) error = `Choose exactly ${formatNumber(path.preparedSpellCapacity)} normal ${path.className} prepared spell${path.preparedSpellCapacity === 1 ? "" : "s"}.`;
  else if (prepared.some((spellId) => alwaysPrepared.has(spellId))) error = "Always-prepared spells do not consume normal preparation capacity.";
  else if (path.acquisitionMode === "spellbook") {
    const resultingBook = new Set([...existingBook, ...restored, ...additions]);
    if (prepared.some((spellId) => !resultingBook.has(spellId))) error = "Wizard prepared spells must come from the resulting spellbook.";
  } else if (prepared.some((spellId) => !eligible.has(spellId))) error = `Choose prepared spells from the eligible ${path.className} spell list.`;
  if (!error && path.replacementLimit !== undefined) {
    const prior = previousChoices(path, alwaysPrepared);
    const removed = prior.filter((id) => !prepared.includes(id)).length;
    if (removed > path.replacementLimit) {
      error = `Keep at least ${prior.length - path.replacementLimit} of your ${prior.length} current ${path.className} spells. You can replace ${path.replacementLimit} at this level.`;
    }
  }
  return {
    complete: !error,
    preparedCount: prepared.length,
    preparedRequired: path.preparedSpellCapacity,
    spellbookAdditionCount: additions.length,
    spellbookAdditionsRequired: path.spellbookAdditions,
    ...(error ? { error } : {})
  };
}

export function advancementSpellChoicePayload(
  path: AdvancementSpellPathInfo | undefined, preparedSpellIds: string[], wizardSpellbookAdditions: string[], cantripIds: string[] = [], recoveryIds: string[] = []
): { classPreparedSpellChoices?: string[]; wizardSpellbookAdditions?: string[]; wizardSpellbookRecovery?: string[]; classCantripChoices?: string[] } {
  if (!path) return {};
  return {
    classPreparedSpellChoices: normalizedSpellIds(preparedSpellIds),
    ...(cantripIds.length ? { classCantripChoices: normalizedSpellIds(cantripIds) } : {}),
    ...(recoveryIds.length ? { wizardSpellbookRecovery: normalizedSpellIds(recoveryIds) } : {}),
    ...(path.spellbookAdditions > 0 ? { wizardSpellbookAdditions: normalizedSpellIds(wizardSpellbookAdditions) } : {})
  };
}

const matches = (spell: AdvancementEligibleSpell, search: string) => !search.trim() || [spell.name, spell.id, spell.school ?? "", String(spell.level)].some((value) => value.toLowerCase().includes(search.trim().toLowerCase()));
const toggle = (current: string[], spellId: string, checked: boolean, maximum: number): string[] => {
  if (!checked) return current.filter((candidate) => candidate !== spellId);
  return current.includes(spellId) || current.length >= maximum ? current : [...current, spellId];
};

function WizardSpellPicker(props: {
  selected: string[];
  count: number;
  options: AdvancementEligibleSpell[];
  recovery?: boolean;
  invalid?: boolean;
  firstRef?: RefObject<HTMLInputElement | null>;
  onChange?(ids: string[]): void;
  canChoose: boolean;
}) {
  const [search, setSearch] = useState("");
  const label = props.recovery ? "Wizard spellbook recovery" : "Wizard spellbook additions";
  const limit = props.selected.length >= props.count;
  return <fieldset className="advancement-ability-allocation" aria-label={label}>
    <legend>{props.recovery ? "Restore" : "Choose exactly"} {formatNumber(props.count)} {props.recovery
      ? "missing spell" + (props.count === 1 ? "" : "s") : "new spellbook spells"} ({formatNumber(props.selected.length)}/{formatNumber(props.count)})</legend>
    <label><span>{props.recovery ? "Search missing spells" : "Search eligible additions"}</span>
      <input aria-label={`Search ${label}`} value={search} onChange={(event) => setSearch(event.target.value)} />
    </label>
    <div className="advancement-spell-grid">
      {props.options.filter((spell) => matches(spell, search)).map((spell, index) => {
        const checked = props.selected.includes(spell.id);
        return <label key={spell.id}>
          <input ref={index === 0 ? props.firstRef : undefined} aria-invalid={props.invalid} aria-describedby={props.invalid ? "advancement-error" : undefined}
            type="checkbox" checked={checked} disabled={!props.canChoose || !props.onChange || (!checked && limit)}
            onChange={(event) => props.onChange?.(toggle(props.selected, spell.id, event.target.checked, props.count))} />
          <span><strong>{spell.name}</strong><small>Level {formatNumber(spell.level)}{spell.school ? ` · ${titleCaseLabel(spell.school)}` : ""}{spell.ritual ? " · ritual" : ""}</small></span>
        </label>;
      })}
    </div>
  </fieldset>;
}

export function AdvancementSpellChoices(props: {
  path: AdvancementSpellPathInfo;
  preparedSpellIds: string[];
  wizardSpellbookAdditions: string[];
  existingSpellbookIds?: string[];
  wizardSpellbookRecovery?: string[];
  invalidRecovery?: boolean;
  firstRecoveryRef?: RefObject<HTMLInputElement | null>;
  alwaysPreparedSpellIds?: string[];
  canChoose: boolean;
  cantripIds?: string[];
  invalidCantrips?: boolean;
  firstCantripRef?: RefObject<HTMLInputElement | null>;
  onCantripIdsChange?(values: string[]): void;
  invalidPrepared?: boolean;
  invalidSpellbook?: boolean;
  firstPreparedRef?: RefObject<HTMLInputElement | null>;
  firstSpellbookRef?: RefObject<HTMLInputElement | null>;
  onPreparedSpellIdsChange(values: string[]): void;
  onWizardSpellbookChange(additions: string[], recovery: string[]): void;
}) {
  const [preparedSearch, setPreparedSearch] = useState("");
  const existingBook = normalizedSpellIds(props.path.wizardBook?.spellIds ?? props.existingSpellbookIds ?? []);
  const repair = props.path.wizardBook?.recovery;
  const restored = props.wizardSpellbookRecovery ?? [];
  const alwaysPrepared = normalizedSpellIds([...(props.alwaysPreparedSpellIds ?? []), ...(props.path.alwaysPreparedSpellIds ?? [])]);
  const cantrips = props.path.cantrips;
  const cantripIds = props.cantripIds ?? [];
  const status = advancementSpellSelectionStatus(props.path, props.preparedSpellIds, props.wizardSpellbookAdditions, existingBook, alwaysPrepared, cantripIds, restored);
  const eligibleById = new Map(props.path.eligibleSpells.map((spell) => [spell.id.toLowerCase(), spell]));
  const selectedAdditions = normalizedSpellIds(props.wizardSpellbookAdditions);
  const preparedCandidates: AdvancementEligibleSpell[] = props.path.acquisitionMode === "spellbook"
    ? normalizedSpellIds([...existingBook, ...restored, ...selectedAdditions]).map((id) => eligibleById.get(id) ?? { id, name: prettyOriginId(id), level: 1, ritual: false, classes: [props.path.className], source: "character spellbook" })
    : props.path.eligibleSpells;
  const prior = previousChoices(props.path, new Set(alwaysPrepared));
  const keep = normalizedSpellIds([...props.preparedSpellIds, ...prior]);
  const canKeep = keep.length > props.preparedSpellIds.length && keep.length <= props.path.preparedSpellCapacity
    && prior.every((id) => preparedCandidates.some((spell) => spell.id === id));
  const spellbookCandidates = props.path.eligibleSpells.filter((spell) => !existingBook.includes(spell.id.toLowerCase()) && (!repair || !alwaysPrepared.includes(spell.id.toLowerCase())));
  const recoveryOptions = repair ? spellbookCandidates.filter((spell) => spell.level <= repair.maxSpellLevel && !selectedAdditions.includes(spell.id)) : [];
  const additionOptions = spellbookCandidates.filter((spell) => !restored.includes(spell.id));
  // A saved choice may no longer have a checkbox after another editor changes the book.
  const keptRecovery = restored.filter((id) => recoveryOptions.some((spell) => spell.id === id));
  const keptAdditions = selectedAdditions.filter((id) => additionOptions.some((spell) => spell.id === id));
  const outdated = props.path.acquisitionMode === "spellbook" && (
    keptRecovery.length !== restored.length || keptAdditions.length !== selectedAdditions.length ||
    props.preparedSpellIds.some((id) => alwaysPrepared.includes(id) || !preparedCandidates.some((spell) => spell.id === id))
  );
  const modeLabel = props.path.acquisitionMode === "spellbook" ? "Wizard spellbook"
    : props.path.acquisitionMode === "prepared-long-rest" ? "Prepared after a Long Rest" : "Prepared on class advancement";
  return (
    <section className="advancement-spell-choices" aria-label={`${props.path.className} spell advancement`}>
      <div className="operator-heading">
        <div><strong>{props.path.className} level {formatNumber(props.path.nextClassLevel)} spells</strong><p>{modeLabel}</p></div>
        <span className="status-pill">{titleCaseLabel(props.path.spellcastingAbility)} · spell level 1–{formatNumber(props.path.maxSpellLevel)}</span>
      </div>
      {alwaysPrepared.length > 0 && <p className="creator-note">Always prepared without using these choices: {alwaysPrepared.map((id) => eligibleById.get(id)?.name ?? prettyOriginId(id)).join(", ")}.</p>}
      {cantrips && props.onCantripIdsChange && <fieldset className="advancement-ability-allocation" aria-label={`${props.path.className} new cantrips`}>
        <legend>Choose {cantrips.additions} new cantrip{cantrips.additions === 1 ? "" : "s"} ({cantripIds.length}/{cantrips.additions})</legend>
        <small>These stay ready without using a spell slot. Leave all unchecked only if the GM will handle the grant.</small>
        <div className="advancement-spell-grid">{cantrips.options.map(({ id, name }, index) => {
          const checked = cantripIds.includes(id);
          return <label key={id}>
            <input type="checkbox" checked={checked} ref={index === 0 ? props.firstCantripRef : undefined} aria-invalid={props.invalidCantrips}
              disabled={!props.canChoose || (!checked && cantripIds.length >= cantrips.additions)}
              onChange={(event) => props.onCantripIdsChange?.(toggle(cantripIds, id, event.target.checked, cantrips.additions))} />
            <span>{name}</span>
          </label>;
        })}</div>
      </fieldset>}
      {outdated && <div className="creator-note">
        The book changed. Keep the choices that still fit and review the rest.{" "}
        <button type="button" className="ghost-button small" disabled={!props.canChoose}
          onClick={() => props.onWizardSpellbookChange(keptAdditions, keptRecovery)}>Remove outdated spell choices</button>
      </div>}
      {repair && <>
        <p className="creator-note">
          Your spellbook is too small to prepare the next level’s spells. Restore missing spells up to spell level {formatNumber(repair.maxSpellLevel)} from your previous Wizard levels.
          {" "}This keeps your existing book and leaves both new choices available.
        </p>
        <WizardSpellPicker recovery count={repair.count} selected={restored}
          options={recoveryOptions} canChoose={props.canChoose} firstRef={props.firstRecoveryRef} invalid={props.invalidRecovery}
          onChange={(ids) => props.onWizardSpellbookChange(selectedAdditions, ids)} />
      </>}
      {props.path.spellbookAdditions > 0 && <WizardSpellPicker count={props.path.spellbookAdditions} selected={props.wizardSpellbookAdditions}
        options={additionOptions} canChoose={props.canChoose} firstRef={props.firstSpellbookRef} invalid={props.invalidSpellbook}
        onChange={(ids) => props.onWizardSpellbookChange(ids, restored)} />}
      <fieldset className="advancement-ability-allocation" aria-label={`${props.path.className} prepared spells`}>
        <legend>Choose exactly {formatNumber(props.path.preparedSpellCapacity)} normal prepared spells ({formatNumber(status.preparedCount)}/{formatNumber(status.preparedRequired)})</legend>
        {prior.length > 0 && <>
          <small>Current choices · {prior.map((id) => eligibleById.get(id)?.name ?? prettyOriginId(id)).join(", ")}.
            {props.path.replacementLimit !== undefined && ` Replace up to ${props.path.replacementLimit} while filling new spots.`}</small>
          <button type="button" className="ghost-button small" disabled={!props.canChoose || !canKeep}
            onClick={() => props.onPreparedSpellIdsChange(keep)}>Keep current preparations</button>
        </>}
        <label><span>Search prepared spells</span><input aria-label={`Search ${props.path.className} prepared spells`} value={preparedSearch} onChange={(event) => setPreparedSearch(event.target.value)} /></label>
        <div className="advancement-spell-grid">
          {preparedCandidates.filter((spell) => !alwaysPrepared.includes(spell.id.toLowerCase()) && matches(spell, preparedSearch)).map((spell, index) => {
            const checked = props.preparedSpellIds.includes(spell.id);
            return <label key={spell.id}><input ref={index === 0 ? props.firstPreparedRef : undefined} aria-invalid={props.invalidPrepared} aria-describedby={props.invalidPrepared ? "advancement-error" : undefined} type="checkbox" checked={checked} disabled={!props.canChoose || (!checked && props.preparedSpellIds.length >= props.path.preparedSpellCapacity)} onChange={(event) => props.onPreparedSpellIdsChange(toggle(props.preparedSpellIds, spell.id, event.target.checked, props.path.preparedSpellCapacity))} /><span><strong>{spell.name}</strong><small>Level {formatNumber(spell.level)}{spell.school ? ` · ${titleCaseLabel(spell.school)}` : ""}{spell.ritual ? " · ritual" : ""}</small></span></label>;
          })}
        </div>
      </fieldset>
      <p className={status.complete ? "advancement-choice-status complete" : "advancement-choice-status"} role="status">{status.complete ? `${props.path.className} spell choices are complete.` : status.error}</p>
    </section>
  );
}
