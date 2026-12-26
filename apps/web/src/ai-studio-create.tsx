import type { Actor, Token } from "@open-tabletop/core";
import { Image as ImageIcon, Map as MapIcon, NotebookPen, ScrollText, Sparkles, Swords } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { AiStudioRuns, type AiStudioRunActions } from "./ai-studio-runs.js";
import { t } from "./i18n.js";
import type { AiEncounterDifficulty, AiStudio, AiStudioTask } from "./use-ai-studio.js";

export interface AiStudioCreateProps extends AiStudioRunActions {
  studio: AiStudio;
  autoApprove: boolean;
  /** False until AI is set up, on, and allowed for this campaign. */
  ready: boolean;
  scene?: { id: string; name: string };
  selectedToken?: Token;
  tokens: Token[];
  tokensWithoutArt: Token[];
  selectToken(tokenId: string): void;
  party: Actor[];
  can: Record<AiStudioTask, boolean>;
}

const difficulties = (): Array<{ id: AiEncounterDifficulty; label: string }> => [
  { id: "easy", label: t("Easy") }, { id: "standard", label: t("Standard") }, { id: "hard", label: t("Hard") }, { id: "deadly", label: t("Deadly") },
];

const encounterIdeas = () => [t("Goblins ambush the party at a rope bridge in the rain"), t("Restless dead guard a flooded crypt"), t("A smugglers' dock at night, with a way to talk it out")];

// Browsers can consider a field visible even when the sticky submit bar covers it.
function revealFocusedField(target: Element) {
  if (!target.matches(":focus-visible, textarea")) return;
  const submit = target.closest(".ai-task-form")?.querySelector(".ai-submit");
  const stage = submit?.closest(".ai-studio-stage");
  if (!stage || !submit || submit.contains(target)) return;
  const field = (target.closest("label") ?? target).getBoundingClientRect();
  const covered = field.bottom - submit.getBoundingClientRect().top + 8;
  if (covered > 0) stage.scrollTop += Math.max(0, Math.min(covered, field.top - stage.getBoundingClientRect().top - 8));
}

export function AiStudioCreate(props: AiStudioCreateProps) {
  const { studio, scene, party } = props;
  const { draft, editDraft } = studio;
  const main = useRef<HTMLDivElement>(null);
  // The model and approval controls can appear after the user starts typing.
  useLayoutEffect(() => {
    const active = main.current?.querySelector(":focus");
    if (active) revealFocusedField(active);
  }, [props.ready]);
  const tasks: Array<{ id: AiStudioTask; label: string; detail: string; icon: ReactNode }> = [
    { id: "encounter", label: t("Encounter"), detail: t("A scene, a map and painted enemies, ready to run"), icon: <Swords size={18} /> },
    { id: "map", label: t("Battle map"), detail: scene ? t("Paint a map for {0}", scene.name) : t("Open a scene first"), icon: <MapIcon size={18} /> },
    { id: "token", label: t("Token art"), detail: t("Portraits for the tokens on this scene"), icon: <ImageIcon size={18} /> },
    { id: "recap", label: t("Session recap"), detail: t("Write up what happened"), icon: <ScrollText size={18} /> },
    { id: "memory", label: t("Campaign memory"), detail: t("Save facts AI should remember"), icon: <NotebookPen size={18} /> },
  ];
  const busy = (task: AiStudioTask) => studio.runs.some((run) => run.task === task && run.status === "running");
  const blocked = (task: AiStudioTask) => !props.ready || !props.can[task] || busy(task);
  const label = (task: AiStudioTask, idle: string) => busy(task) ? t("Working…") : idle;
  const automatic = props.autoApprove && props.canApply;
  const outcome = !props.canApply ? t("Someone who may apply AI changes has to approve this.")
    : !automatic ? t("You check the result before anything changes.")
    : draft.task === "memory" ? t("Facts are saved automatically. You can manage them in Memory.")
    : draft.task === "encounter" || draft.task === "recap" ? t("Changes apply automatically. You can manage saved facts separately in Memory.")
    : props.canRevert ? t("The result goes straight onto your table. You can undo it.") : t("The result goes straight onto your table.");
  const selectedToken = props.selectedToken;
  const tokenArt = (tokens: Token[]) => void studio.paintTokens({ prompt: draft.token.trim(), sceneName: scene?.name, tokens });

  return (
    <div className="ai-create">
      <nav className="ai-tasks" aria-label={t("What to create")}>
        {tasks.map((task) => (
          <button key={task.id} type="button" className="ai-task" aria-pressed={draft.task === task.id} onClick={() => editDraft({ task: task.id })}>
            {task.icon}
            <span><strong>{task.label}</strong><small>{task.detail}</small></span>
            {busy(task.id) && <i className="ai-task-busy" aria-label={t("Working")} />}
          </button>
        ))}
      </nav>
      <div className="ai-create-main" ref={main} onFocus={(event) => revealFocusedField(event.target)}>
        {draft.task === "encounter" && (
          <form className="ai-task-form" aria-label={t("Encounter")} onSubmit={(event) => {
            event.preventDefault();
            void studio.draftEncounter({ prompt: draft.encounter.trim(), difficulty: draft.difficulty, withMap: draft.withMap && props.can.map, withArt: draft.withArt && props.can.token, partyActorIds: draft.withParty ? party.map((actor) => actor.id) : [] });
          }}>
            <h2>{t("What should happen?")}</h2>
            <textarea aria-label={t("What should happen?")} rows={4} maxLength={10_000} value={draft.encounter} placeholder={t("Describe the place, the enemies or the mood. A sentence is enough.")} onChange={(event) => editDraft({ encounter: event.target.value })} />
            {!draft.encounter.trim() && <div className="ai-ideas" aria-label={t("Ideas")}>{encounterIdeas().map((idea) => <button key={idea} type="button" onClick={() => editDraft({ encounter: idea })}><Sparkles size={13} aria-hidden="true" /> {idea}</button>)}</div>}
            <fieldset className="ai-choice">
              <legend>{t("Difficulty")}</legend>
              {difficulties().map((level) => <label key={level.id}><input type="radio" name="ai-difficulty" checked={draft.difficulty === level.id} onChange={() => editDraft({ difficulty: level.id })} />{level.label}</label>)}
            </fieldset>
            <div className="ai-encounter-options">
              <label className="ai-check"><input type="checkbox" checked={draft.withMap && props.can.map} disabled={!props.can.map} onChange={(event) => editDraft({ withMap: event.target.checked })} /><span>{t("Paint a map")}<small>{t("Everyone is placed on solid ground once it is painted")}</small></span></label>
              <label className="ai-check"><input type="checkbox" checked={draft.withArt && props.can.token} disabled={!props.can.token} onChange={(event) => editDraft({ withArt: event.target.checked })} /><span>{t("Paint the monsters")}<small>{t("One portrait for each kind, on every token")}</small></span></label>
              <label className="ai-check"><input type="checkbox" checked={draft.withParty && party.length > 0} disabled={!party.length} onChange={(event) => editDraft({ withParty: event.target.checked })} /><span>{t("Place the party too")}<small>{party.length ? party.map((actor) => actor.name).join(", ") : t("There are no characters yet")}</small></span></label>
            </div>
            <Submit text={label("encounter", t("Draft Encounter"))} disabled={blocked("encounter") || !draft.encounter.trim()} note={outcome} />
          </form>
        )}
        {draft.task === "map" && (
          <form className="ai-task-form" aria-label={t("Battle map")} onSubmit={(event) => { event.preventDefault(); if (scene) void studio.paintMap({ prompt: draft.map.trim(), scene }); }}>
            <h2>{scene ? t("What does {0} look like?", scene.name) : t("Open a scene first")}</h2>
            <textarea aria-label={t("AI map generation prompt")} rows={4} value={draft.map} placeholder={t("Terrain, walls, cover, light. Leave it empty to go by the scene's name.")} onChange={(event) => editDraft({ map: event.target.value })} />
            <p className="ai-form-note">{t("The new map replaces the scene's background. Tokens stay where they are.")}</p>
            <Submit text={label("map", t("Generate Map"))} disabled={blocked("map") || !scene} note={outcome} />
          </form>
        )}
        {draft.task === "token" && (
          <form className="ai-task-form" aria-label={t("Token art")} onSubmit={(event) => { event.preventDefault(); if (selectedToken) tokenArt([selectedToken]); }}>
            <h2>{t("Who needs a portrait?")}</h2>
            <label className="ai-field">{t("Token")}
              <select aria-label={t("AI token generation target")} value={selectedToken?.id ?? ""} disabled={!props.tokens.length} onChange={(event) => props.selectToken(event.target.value)}>
                <option value="">{props.tokens.length ? t("Choose a token") : t("There are no tokens on this scene")}</option>
                {props.tokens.map((token) => <option key={token.id} value={token.id}>{token.name}</option>)}
              </select>
            </label>
            <label className="ai-field">{t("Style (optional)")}
              <textarea aria-label={t("AI token generation prompt")} rows={3} value={draft.token} placeholder={t("Oil painting, muted colors, a scar over one eye")} onChange={(event) => editDraft({ token: event.target.value })} />
            </label>
            <Submit text={label("token", t("Generate Token Art"))} disabled={blocked("token") || !selectedToken} note={outcome}>
              {(noteId) => props.tokensWithoutArt.length > 1 && <button className="ghost-button" type="button" aria-describedby={noteId} disabled={blocked("token")} onClick={() => tokenArt(props.tokensWithoutArt)}><ImageIcon size={16} /> {t("Paint all {0} without art", props.tokensWithoutArt.length)}</button>}
            </Submit>
          </form>
        )}
        {draft.task === "recap" && (
          <form className="ai-task-form" aria-label={t("Session recap")} onSubmit={(event) => { event.preventDefault(); void studio.recapSession(draft.recapTarget?.id); }}>
            <h2>{draft.recapTarget ? t("Recap {0}", draft.recapTarget.title) : t("Write up the last session")}</h2>
            {draft.recapTarget && <button type="button" className="ghost-button small" onClick={() => editDraft({ recapTarget: undefined })}>{t("Use latest session")}</button>}
            <p>{t("AI goes through what happened at the table and writes a journal page about it.")}</p>
            <Submit text={label("recap", t("Recap Session"))} disabled={blocked("recap")} note={outcome} />
          </form>
        )}
        {draft.task === "memory" && (
          <form className="ai-task-form" aria-label={t("Campaign memory")} onSubmit={(event) => { event.preventDefault(); void studio.extractMemory(draft.memory); }}>
            <h2>{t("What should AI remember?")}</h2>
            <textarea aria-label={t("Notes to remember")} rows={5} value={draft.memory} placeholder={t("Paste notes, or leave it empty to look through the campaign.")} onChange={(event) => editDraft({ memory: event.target.value })} />
            <Submit text={label("memory", t("Extract Memory"))} disabled={blocked("memory")} note={outcome} />
          </form>
        )}
        <AiStudioRuns {...props} />
      </div>
    </div>
  );
}

function Submit(props: { text: string; disabled: boolean; note: string; children?(noteId: string): ReactNode }) {
  const noteId = useId();
  return (
    <div className="ai-submit">
      <button className="primary-button" type="submit" aria-describedby={noteId} disabled={props.disabled}><Sparkles size={16} /> {props.text}</button>
      {props.children?.(noteId)}
      <small id={noteId}>{props.note}</small>
    </div>
  );
}
