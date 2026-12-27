import type { Actor, Token } from "@open-tabletop/core";
import { AudioLines, Image as ImageIcon, Map as MapIcon, NotebookPen, ScrollText, Sparkles, Swords } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AiStudioRuns, type AiStudioRunActions } from "./ai-studio-runs.js";
import { t } from "./i18n.js";
import type { AiEncounterDifficulty, AiStudio, AiStudioTask } from "./use-ai-studio.js";

export interface AiStudioCreateProps extends AiStudioRunActions {
  studio: AiStudio;
  autoApprove: boolean;
  codexSound?: boolean;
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
  if (!target.matches(":focus-visible, textarea, input, select")) return;
  const submit = target.closest(".ai-task-form")?.querySelector(".ai-submit");
  const stage = submit?.closest(".ai-studio-stage");
  if (!stage || !submit || submit.contains(target)) return;
  const area = stage.getBoundingClientRect();
  const viewport = window.visualViewport;
  const start = Math.max(area.top, viewport?.offsetTop ?? 0);
  const end = Math.min(area.bottom, submit.getBoundingClientRect().top,
    viewport ? viewport.height + viewport.offsetTop : area.bottom);
  // A keyboard can leave room for the input but not its wrapped label.
  const label = target.closest("label")?.getBoundingClientRect();
  const field = label && label.height + 4 <= end - start ? label : target.getBoundingClientRect();
  const padding = Math.max(0, Math.min(8, (end - start - field.height) / 2));
  const top = field.top - start - padding;
  const covered = field.bottom - end + padding;
  if (top < 0 || covered > 0) stage.scrollTop += Math.min(covered > 0 ? covered : 0, top);
}

export function AiStudioCreate(props: AiStudioCreateProps) {
  const { studio, scene, party } = props;
  const { draft, editDraft } = studio;
  const main = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(false);
  const [editing, setEditing] = useState(false);
  // The model and approval controls can appear after the user starts typing.
  useLayoutEffect(() => {
    const root = main.current;
    if (!root) return;
    const stage = root.closest<HTMLElement>(".ai-studio-stage");
    const reveal = () => {
      if (stage && window.visualViewport) {
        const { height, offsetTop } = window.visualViewport;
        const keyboard = Math.max(0, stage.getBoundingClientRect().bottom - offsetTop - height);
        // Measure the space left for the field after compacting the scene header.
        if (keyboard > 1) stage.dataset.keyboard = height < 320 ? "compact" : "";
        else delete stage.dataset.keyboard;
        const area = stage.getBoundingClientRect();
        stage.style.setProperty("--studio-keyboard", `${keyboard}px`);
        stage.style.setProperty("--studio-visible", `${area.bottom - keyboard - Math.max(area.top, offsetTop)}px`);
      }
      const active = root.querySelector(":focus");
      if (active) revealFocusedField(active);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    if (stage) observer.observe(stage);
    const bar = stage?.querySelector(".ai-studio-bar");
    if (bar) observer.observe(bar);
    const submit = root.querySelector(".ai-submit");
    if (submit) observer.observe(submit);
    window.visualViewport?.addEventListener("resize", reveal);
    window.visualViewport?.addEventListener("scroll", reveal);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", reveal);
      window.visualViewport?.removeEventListener("scroll", reveal);
      stage?.style.removeProperty("--studio-keyboard");
      stage?.style.removeProperty("--studio-visible");
      stage?.removeAttribute("data-keyboard");
    };
  }, [props.ready, editing, draft.task]);
  const tasks: Array<{ id: AiStudioTask; label: string; detail: string; icon: ReactNode }> = [
    { id: "encounter", label: t("Encounter"), detail: t("A scene, a map and painted enemies, ready to run"), icon: <Swords size={18} /> },
    { id: "map", label: t("Battle map"), detail: scene ? t("Paint a map for {0}", scene.name) : t("Open a scene first"), icon: <MapIcon size={18} /> },
    { id: "token", label: t("Token art"), detail: t("Portraits for the tokens on this scene"), icon: <ImageIcon size={18} /> },
    { id: "sound", label: t("Sound"), detail: t("Effects and looping ambience"), icon: <AudioLines size={18} /> },
    { id: "recap", label: t("Session recap"), detail: t("Write up what happened"), icon: <ScrollText size={18} /> },
    { id: "memory", label: t("Campaign memory"), detail: t("Save facts AI should remember"), icon: <NotebookPen size={18} /> },
  ];
  const busy = (task: AiStudioTask) => studio.runs.some((run) => run.task === task && run.status === "running");
  const blocked = (task: AiStudioTask) => !props.ready || !props.can[task] || busy(task);
  const label = (task: AiStudioTask, idle: string) => busy(task) ? t("Working…") : idle;
  const automatic = props.autoApprove && props.canApply;
  const outcome = !props.canApply ? t("Someone who may apply AI changes has to approve this.")
    : !automatic ? t("You check the result before anything changes.")
    : draft.task === "sound" ? t("Saved automatically. Add the sound to Tracks when you’re ready.")
    : draft.task === "memory" ? t("Facts are saved automatically. You can manage them in Memory.")
    : draft.task === "encounter" || draft.task === "recap" ? t("Changes apply automatically. You can manage saved facts separately in Memory.")
    : props.canRevert ? t("The result goes straight onto your table. You can undo it.") : t("The result goes straight onto your table.");
  const soundUnavailable = (renderer: typeof draft.soundRenderer | undefined) =>
    blocked("sound") || (renderer === "codex-sound" && !props.codexSound);
  const soundDisabled = soundUnavailable(draft.soundRenderer) || !draft.sound.trim() || !(Number(draft.soundSeconds) >= 0.5 && Number(draft.soundSeconds) <= 30);
  const selectedToken = props.selectedToken;
  const tokenArt = (tokens: Token[]) => void studio.paintTokens({ prompt: draft.token.trim(), sceneName: scene?.name, tokens });

  return (
    <div className="ai-create">
      <nav className="ai-tasks" aria-label={t("What to create")} data-chosen={chosen || undefined}>
        {tasks.map((task) => (
          <button key={task.id} type="button" className="ai-task" aria-pressed={draft.task === task.id} onClick={() => {
            setChosen(draft.task !== task.id || !chosen);
            setEditing(false);
            editDraft({ task: task.id });
          }}>
            {task.icon}
            <span><strong>{task.label}</strong><small>{task.detail}</small></span>
            {busy(task.id) && <i className="ai-task-busy" aria-label={t("Working")} />}
          </button>
        ))}
        <button className="ghost-button ai-change-task" type="button" onClick={(event) => {
          setChosen(false);
          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        }}>{t("Change task")}</button>
      </nav>
      <div className="ai-create-main" ref={main} data-editing={editing || undefined} onFocus={(event) => {
        if (event.target.closest(".ai-task-form") && !event.target.closest(".ai-submit")) setEditing(true);
        revealFocusedField(event.target);
      }}>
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
        {draft.task === "sound" && (
          <form className="ai-task-form" aria-label={t("Sound")} onSubmit={(event) => {
            event.preventDefault();
            if (!soundDisabled) void studio.generateSound({
              prompt: draft.sound.trim(), name: draft.soundName.trim() || undefined,
              kind: draft.soundKind, renderer: draft.soundRenderer, durationSeconds: Number(draft.soundSeconds),
            });
          }}>
            <h2>{t("What should the party hear?")}</h2>
            <fieldset className="ai-choice">
              <legend>{t("Sound type")}</legend>
              <label><input type="radio" name="ai-sound" checked={draft.soundKind === "sfx"} onChange={() => editDraft({ soundKind: "sfx", soundSeconds: "3" })} />{t("Sound effect")}</label>
              <label><input type="radio" name="ai-sound" checked={draft.soundKind === "ambient"} onChange={() => editDraft({ soundKind: "ambient", soundSeconds: "12" })} />{t("Ambient loop")}</label>
            </fieldset>
            <textarea aria-label={t("Sound description")} rows={3} maxLength={1000} required value={draft.sound}
              placeholder={draft.soundKind === "ambient" ? t("Wind through pine trees with a stream in the distance") : t("A small bronze alarm bell rings once, then slowly fades")}
              onChange={(event) => editDraft({ sound: event.target.value })} />
            <div className="ai-sound-fields">
              <label className="ai-field">{t("Sound name")}
                <input type="text" maxLength={120} value={draft.soundName} placeholder={t("Optional")} onChange={(event) => editDraft({ soundName: event.target.value })} />
              </label>
              <label className="ai-field">{t("Duration (seconds)")}
                <input type="number" min="0.5" max="30" step="0.1" required value={draft.soundSeconds} onChange={(event) => editDraft({ soundSeconds: event.target.value })} />
              </label>
            </div>
            {(props.codexSound || draft.soundRenderer === "codex-sound") && (
              <label className="ai-field">{t("Sound source")}
                <select value={draft.soundRenderer} onChange={(event) => editDraft({ soundRenderer: event.target.value === "codex-sound" ? "codex-sound" : "synth" })}>
                  <option value="synth">{t("AI design · local WAV")}</option>
                  <option value="codex-sound" disabled={!props.codexSound}>{t("Codex Sound tool")}</option>
                </select>
              </label>
            )}
            <p className="ai-form-note">{draft.soundRenderer === "synth"
              ? t("Your selected model designs the sound. The host renders a WAV you can preview privately.")
              : t("Your description goes to the host’s configured Codex Sound tool. Usage limits may apply.")}</p>
            <Submit text={label("sound", t("Generate Sound"))} disabled={soundDisabled} note={outcome} />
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
        <AiStudioRuns {...props} soundUnavailable={soundUnavailable} />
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
