import { browserUuid } from "./browser-uuid.js";
import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import type { Actor, MapAsset, Token } from "@open-tabletop/core";
import { ChevronDown, ChevronUp, Dices, Swords, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import type { CampaignMemberInfo } from "./api.js";
import { canRollCharacterInitiative, hiddenInitiative, initialCombatSetupTokenIds, isNpcInitiativeActor, moveCombatSetupToken, validateCombatSetup, type CombatSetupSubmission } from "./combat-setup.js";
import { t } from "./i18n.js";
import { MonsterPilotChoice } from "./monster-pilot-choice.js";
import { useModalAccessibility } from "./modal-accessibility.js";

export function CombatSetupDialog(props: {
  sceneName: string;
  tokens: Token[];
  actors: Actor[];
  assets?: readonly MapAsset[];
  seat?: CampaignMemberInfo;
  initialSelectedTokenIds: string[];
  surpriseEnabled: boolean;
  /** This seat may have the AI play the monsters. */
  canRunMonsters?: boolean;
  onConfirm(input: CombatSetupSubmission): Promise<void>;
  onClose(): void;
}) {
  const [selectedTokenIds, setSelectedTokenIds] = useState(() => initialCombatSetupTokenIds(props.tokens, props.initialSelectedTokenIds));
  const [initiativeDrafts, setInitiativeDrafts] = useState<Record<string, string>>({});
  const [surprisedTokenIds, setSurprisedTokenIds] = useState<Set<string>>(() => new Set());
  const [rollNpcInitiative, setRollNpcInitiative] = useState(true);
  const [rollCharactersFor, setRollCharactersFor] = useState<string>();
  const [manualTurnOrder, setManualTurnOrder] = useState(false);
  const [monsterPilot, setMonsterPilot] = useState<MonsterPilotStyle>();
  const [idempotencyKey] = useState(() => `combat-start:${browserUuid()}`);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const dialogRef = useModalAccessibility<HTMLDivElement>(() => {
    if (!submitting) props.onClose();
  });
  const actorById = useMemo(() => new Map(props.actors.map((actor) => [actor.id, actor])), [props.actors]);
  // Changing the character behind a token or revealing it requires a new opt-in.
  const characters = props.tokens.filter((token) => token.actorId && canRollCharacterInitiative(actorById.get(token.actorId), props.seat));
  const characterScope = characters.length ? JSON.stringify(characters.map((token) => [token.id, token.actorId, hiddenInitiative(token)])) : "";
  const rollCharacterInitiative = characterScope === rollCharactersFor;
  const validation = validateCombatSetup({
    tokens: props.tokens, actors: props.actors, seat: props.seat, selectedTokenIds, initiativeDrafts,
    surprisedTokenIds: [...surprisedTokenIds], surpriseEnabled: props.surpriseEnabled,
    rollNpcInitiative, rollCharacterInitiative, manualTurnOrder
  });
  const selectedSet = new Set(selectedTokenIds);
  const tokenById = new Map(props.tokens.map((token) => [token.id, token]));
  const orderedTokens = [
    ...selectedTokenIds.flatMap((tokenId) => tokenById.has(tokenId) ? [tokenById.get(tokenId)!] : []),
    ...props.tokens.filter((token) => !selectedSet.has(token.id))
  ];

  useEffect(() => {
    const available = new Set(props.tokens.map((token) => token.id));
    setSelectedTokenIds((current) => {
      const next = current.filter((tokenId) => available.has(tokenId));
      return next.length === current.length ? current : next;
    });
  }, [props.tokens]);

  const toggleToken = (tokenId: string, checked: boolean) => {
    setSubmitError("");
    setSelectedTokenIds((current) => checked ? [...current, tokenId] : current.filter((id) => id !== tokenId));
    if (!checked) setSurprisedTokenIds((current) => {
      if (!current.has(tokenId)) return current;
      const next = new Set(current);
      next.delete(tokenId);
      return next;
    });
  };

  const submit = async () => {
    // Browsers expose an incomplete number (for example "-") as an empty value.
    const invalid = dialogRef.current?.querySelector<HTMLInputElement>(".combat-setup-initiative input:invalid");
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    if (!validation.submission || submitting) {
      setSubmitError(validation.error ?? "Review the combatants before starting combat.");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      await props.onConfirm({ ...validation.submission, idempotencyKey, ...(props.canRunMonsters && monsterPilot && { monsterPilot }) });
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : String(error));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop combat-setup-backdrop" role="presentation" onMouseDown={(event) => {
      if (!submitting && event.target === event.currentTarget) props.onClose();
    }}>
      <div ref={dialogRef} className="modal-dialog combat-setup-dialog" role="dialog" aria-modal="true" aria-labelledby="combat-setup-title" tabIndex={-1}>
        <header className="creator-header">
          <div>
            <div className="section-title">{t("Combat setup")}</div>
            <h2 id="combat-setup-title">{t("Review {0}", props.sceneName)}</h2>
            <p>{t("Only checked tokens join combat. Pick two or more on the map first to start with just those.")}</p>
          </div>
          <button className="icon-button" type="button" aria-label={t("Close combat setup")} disabled={submitting} onClick={props.onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="combat-setup-toolbar">
          <span>{t("{0} of {1} selected", selectedTokenIds.length, props.tokens.length)}</span>
          <div className="button-row">
            <button className="ghost-button small" type="button" disabled={submitting || selectedTokenIds.length === props.tokens.length} onClick={() => setSelectedTokenIds(props.tokens.map((token) => token.id))}>{t("Select all")}</button>
            <button className="ghost-button small" type="button" disabled={submitting || selectedTokenIds.length === 0} onClick={() => setSelectedTokenIds([])}>{t("Clear")}</button>
          </div>
        </div>

        <div className="combat-setup-options">
          {props.canRunMonsters && <MonsterPilotChoice value={monsterPilot} disabled={submitting} onChange={setMonsterPilot} />}
          <label className="inline-check combat-setup-roll-option">
            <input type="checkbox" checked={rollNpcInitiative} disabled={submitting} onChange={(event) => {
              setSubmitError("");
              setRollNpcInitiative(event.target.checked);
            }} />
            <span><Dices size={15} /> {t("Server-roll initiative for linked NPCs and monsters")}</span>
          </label>
          {characterScope && <>
            <label className="inline-check combat-setup-roll-option">
              <input type="checkbox" checked={rollCharacterInitiative} disabled={submitting}
                aria-describedby="combat-character-help" onChange={(event) => {
                  setSubmitError("");
                  setRollCharactersFor(event.target.checked ? characterScope : undefined);
                }} />
              <span><Dices size={15} /> {t("Roll for characters without totals")}</span>
            </label>
            <p className="combat-setup-rule-note" id="combat-character-help">
              {t("D&D sheet rolls go to chat. Entered totals stay unchanged. Hidden tokens and linked floors keep rolls GM-only.")}
              {props.surpriseEnabled && <> {t("Surprise adds disadvantage.")}</>}
            </p>
          </>}
          <label className="inline-check combat-setup-manual-order">
            <input type="checkbox" checked={manualTurnOrder} disabled={submitting} onChange={(event) => {
              setSubmitError("");
              setManualTurnOrder(event.target.checked);
            }} />
            <span>{t("Use the reviewed order instead of automatic initiative sorting")}</span>
          </label>
        </div>

        <div className="combat-setup-list" role="list" aria-label={t("Scene combatants")}>
          {props.tokens.length === 0 ? (
            <div className="empty-state compact">{t("This scene has no combat-ready tokens.")}</div>
          ) : orderedTokens.map((token) => {
            const selected = selectedSet.has(token.id);
            const selectedIndex = selectedTokenIds.indexOf(token.id);
            const actor = token.actorId ? actorById.get(token.actorId) : undefined;
            const serverRoll = selected && rollNpcInitiative && isNpcInitiativeActor(actor);
            const optionalTotal = rollCharacterInitiative && canRollCharacterInitiative(actor, props.seat);
            const checkboxId = `combat-setup-${token.id}`;
            return (
              <div className={`combat-setup-participant ${selected ? "selected" : ""}`} role="listitem" key={token.id}>
                <input id={checkboxId} type="checkbox" checked={selected} disabled={submitting} onChange={(event) => toggleToken(token.id, event.target.checked)} />
                <label className="combat-setup-identity" htmlFor={checkboxId}>
                  <Portrait compact name={token.name} src={actorPortraitImage(actor, token, props.assets ?? [])?.src} />
                  <span>
                    <strong>{token.name}</strong>
                    <small>{actor ? isNpcInitiativeActor(actor) ? t("Creature") : t("Character") : t("Unlinked token")}{hiddenInitiative(token) && <> · {t("Hidden from players")}</>}</small>
                  </span>
                </label>
                {selected && (serverRoll ? (
                  <span className="status-pill combat-setup-server-roll">{t("Server roll")}</span>
                ) : (
                  <label className="combat-setup-initiative">
                    <span>{t("Initiative")}</span>
                    <input
                      aria-label={t("{0} initiative", token.name)}
                      type="number"
                      step="any"
                      required={!optionalTotal}
                      inputMode="numeric"
                      value={initiativeDrafts[token.id] ?? ""}
                      disabled={submitting}
                      placeholder={optionalTotal ? t("Roll") : t("Required")}
                      onChange={(event) => {
                        setSubmitError("");
                        setInitiativeDrafts((current) => ({ ...current, [token.id]: event.target.value }));
                      }}
                    />
                  </label>
                ))}
                {selected && props.surpriseEnabled && (
                  <label className="inline-check combat-setup-surprise">
                    <input
                      type="checkbox"
                      checked={surprisedTokenIds.has(token.id)}
                      disabled={submitting}
                      onChange={(event) => setSurprisedTokenIds((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.add(token.id);
                        else next.delete(token.id);
                        return next;
                      })}
                    />
                    <span>{t("Surprised")}</span>
                  </label>
                )}
                {selected && manualTurnOrder && (
                  <div className="button-row combat-setup-order-controls" aria-label={t("{0} turn order controls", token.name)}>
                    <button className="icon-button" type="button" aria-label={t("Move {0} earlier", token.name)} disabled={submitting || selectedIndex <= 0} onClick={() => setSelectedTokenIds((current) => moveCombatSetupToken(current, token.id, -1))}><ChevronUp size={14} /></button>
                    <button className="icon-button" type="button" aria-label={t("Move {0} later", token.name)} disabled={submitting || selectedIndex < 0 || selectedIndex >= selectedTokenIds.length - 1} onClick={() => setSelectedTokenIds((current) => moveCombatSetupToken(current, token.id, 1))}><ChevronDown size={14} /></button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!props.surpriseEnabled && <p className="combat-setup-rule-note" role="status">{t("Surprise is off in this campaign’s rules.")}</p>}

        <footer className="encounter-builder-footer button-row">
          <div className="combat-setup-validation" role={submitError ? "alert" : "status"} aria-live="polite">
            {submitError || validation.error || t("Participants and initiative are ready.")}
          </div>
          {characterScope && !rollCharacterInitiative && !validation.submission && selectedTokenIds.length > 0 && (
            <button className="ghost-button" type="button" disabled={submitting} onClick={() => { setSubmitError(""); setRollCharactersFor(characterScope); }}>
              <Dices size={15} /> {t("Roll for characters")}
            </button>
          )}
          <button className="primary-button" type="button" disabled={submitting || !validation.submission} onClick={() => void submit()}>
            <Swords size={15} /> {submitting ? t("Starting…") : t("Start combat ({0})", selectedTokenIds.length)}
          </button>
        </footer>
      </div>
    </div>
  );
}
