import type { CardDeck, CardDeckRound } from "@open-tabletop/core";
import { Check, Crown, Feather, LockKeyhole, Shuffle, Star, X } from "lucide-react";
import { useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { CardArt } from "./card-deck-art.js";
import type { CardAction } from "./card-deck-controls.js";
import { storyPrompts } from "./card-deck-stories.js";
import { openDraftCopy } from "./local-draft-storage.js";
import { tableDraftKey } from "./table-device.js";
import { createDeviceDraft, useDraftEditor } from "./use-device-draft.js";

type RoundProps = { deck: CardDeck; busy: boolean; act: CardAction };
type ScoreProps = RoundProps & { name(id: string): string; canManage: boolean };

export function roundPromptKey(deck: CardDeck, members: CampaignMemberInfo[], draftKey?: string) {
  const seat = members.find((member) => member.active && member.userId === deck.viewerUserId && member.campaignId === deck.campaignId);
  if (!draftKey || !seat?.permissions.includes("campaign.read") || draftKey !== tableDraftKey("deck", seat)) return;
  return tableDraftKey("deck", seat, "round", deck.id, deck.visibility);
}

function validPrompt(value: unknown): value is string {
  return typeof value === "string" && value.length <= 180 && !/[\r\n]/.test(value);
}

/** A change of audience can leave two independent drafts for the same deck. */
export function reviewRoundPrompts(deck: CardDeck, members: CampaignMemberInfo[], draftKey?: string) {
  const copies = (["public", "gm_only"] as const).flatMap(visibility => {
    const key = roundPromptKey({ ...deck, visibility }, members, draftKey);
    if (!key) return [];
    const copy = openDraftCopy<string>(key);
    const { initial } = copy;
    const prompt = initial.status === "ready" && validPrompt(initial.value) ? initial.value : undefined;
    return [{ visibility, prompt, copy }];
  });
  const prompts = copies.flatMap(({ visibility, prompt }) => prompt === undefined ? [] : [{ visibility, prompt }]);
  const unreadable = copies.some(({ prompt, copy }) => prompt === undefined &&
    (copy.initial.status !== "missing" || !copy.unchanged()));
  return {
    deckId: deck.id, draftKey, prompts, unreadable,
    changed: () => copies.some(({ copy }) => copy.changed()),
    // Only the host's success callback may invoke this. Check each original
    // separately so a concurrent edit survives even after confirmation.
    afterDelete(clear: boolean) {
      let complete = true;
      for (const { prompt, copy } of copies) {
        if (clear && prompt !== undefined) {
          if (copy.change() !== "idle") complete = false;
        } else if (copy.changed()) complete = false;
      }
      return complete;
    },
  };
}

export function RoundSetup({ deck, busy, act, close, promptKey }: RoundProps & { close(): void; promptKey?: string }) {
  const [editor] = useState(() => createDeviceDraft<string | undefined>(promptKey, undefined, validPrompt));
  const [draft, setPrompt, device] = useDraftEditor(editor);
  const reviewed = editor.snapshot();
  const prompt = draft ?? storyPrompts[0]!;
  const next = (storyPrompts.indexOf(prompt) + 1) % storyPrompts.length;
  const canStart = !busy && !!prompt.trim() && deck.handCounts.length > 0 && device.status !== "conflict";
  function start() {
    if (!canStart || !editor.review(reviewed)) return;
    void act({ type: "round.start", prompt: prompt.trim() }, deck.updatedAt,
      draft === undefined ? undefined : () => device.reset(undefined));
  }
  return <section className="deck-tray deck-dealer" aria-label="Set up blind round">
    <div className="deck-line">
      <h3>Blind round</h3>
      <button type="button" className="icon-button" onClick={close} aria-label="Close round setup"><X size={18} /></button>
    </div>
    <p>Ask a question for session zero or a break. Players can offer one card or sit out. Reveal the shuffled answers together and tell the story. Starting closes any pending trades and leaves cards in hand.</p>
    <label>Prompt<input maxLength={180} disabled={busy} value={prompt}
      onChange={(event) => { if (validPrompt(event.target.value)) setPrompt(event.target.value); }} /></label>
    {device.notice}
    <div className="deck-line">
      {!deck.handCounts.length && <p>Deal cards first. Try three each.</p>}
      {deck.visibility === "public" && <p>The prompt goes to chat.</p>}
      {draft !== undefined && <button type="button" className="ghost-button danger" disabled={busy}
        onClick={() => { if (device.discard(undefined)) close(); }}>Discard prompt</button>}
      <button type="button" className="ghost-button" disabled={busy} onClick={() => setPrompt(storyPrompts[next]!)}>Another prompt</button>
      <button type="button" className="primary-button" disabled={!canStart} onClick={start}>Start blind round</button>
    </div>
  </section>;
}

export function RoundScores({ deck, busy, act, canManage, name }: ScoreProps) {
  const [reset, confirm] = useState<string>();
  if (!deck.scores?.length) return null;
  return <div className="deck-seats round-scores" role="group" aria-label="Story points">
    <Star size={15} aria-hidden="true" /> Story points
    {deck.scores.map(({ userId, points }) => <span key={userId}>{name(userId)} <strong>{points}</strong></span>)}
    {canManage && !deck.round && (reset === deck.updatedAt ? <>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => confirm(undefined)}>Keep scores</button>
      <button type="button" className="ghost-button danger" disabled={busy} onClick={() => void act({ type: "round.resetScores" }, reset)}>Confirm clear</button>
    </> : <button type="button" className="ghost-button" disabled={busy} onClick={() => confirm(deck.updatedAt)}>Clear scores</button>)}
  </div>;
}

function Choosing({ round, deck, busy, act, canManage, canPlay }: ScoreProps & { round: Extract<CardDeckRound, { phase: "choosing" }>; canPlay: boolean }) {
  const [review, setReview] = useState<string>();
  const count = round.answerCount;
  const selected = deck.hand.find((card) => card.id === round.selectedCardId);
  return <>
    <div className="deck-line round-count">
      <strong aria-live="polite">{count} {count === 1 ? "answer" : "answers"} in</strong>
      {canManage && (review === deck.updatedAt ? <>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => setReview(undefined)}>Keep choosing</button>
        <button type="button" className="ghost-button danger" disabled={busy} onClick={() => void act({ type: "round.close" }, review)}>Cancel and keep all hands</button>
      </> : <>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => setReview(deck.updatedAt)}>Cancel round</button>
        <button type="button" className="primary-button" disabled={busy || !count} onClick={() => void act({ type: "round.reveal" })}>
          <Shuffle size={15} aria-hidden="true" /> Reveal answers
        </button>
      </>)}
    </div>
    <p>Join in or sit out. The GM can reveal the answers at any time. Only a favorite carries a name, but familiar cards, hand counts or timing could identify you.</p>
    {canPlay && round.choiceUpdatedAt && !!deck.hand.length ? <>
      <div className="deck-line">
        <LockKeyhole size={15} aria-hidden="true" />
        <h3>{selected ? "Your answer · " + selected.face.name : "Choose from your hand"}</h3>
        {selected && <button type="button" className="ghost-button" disabled={busy}
          onClick={() => void act({ type: "round.withdraw" }, round.choiceUpdatedAt)}>Withdraw answer</button>}
      </div>
      <div className="round-grid" role="group" aria-label="Your answer choices">
        {deck.hand.map(({ id, face }) => <article className="round-card" key={id} data-highlight={selected?.id === id || undefined}>
          <CardArt back={deck.back} face={face} />
          <div>
            <h3>{face.name}</h3>
            {"text" in face && face.text && <p>{face.text}</p>}
            <button type="button" className="ghost-button" disabled={busy || selected?.id === id}
              aria-label={(selected?.id === id ? "Your answer · " : "Answer with ") + face.name}
              onClick={() => void act({ type: "round.choose", cardId: id }, round.choiceUpdatedAt)}>
              {selected?.id === id ? <><Check size={14} /> Selected</> : selected ? "Change answer" : "Submit answer"}
            </button>
          </div>
        </article>)}
      </div>
    </> : <p>Watch for the reveal. You can join a later round with a card in hand.</p>}
  </>;
}

function Answers({ round, deck, busy, act, canManage, name }: ScoreProps & { round: Extract<CardDeckRound, { phase: "revealed" }> }) {
  const [favorite, choose] = useState<string>();
  const winner = round.winner;
  return <>
    <div className="deck-line round-count">
      {winner ? <strong><Crown size={16} aria-hidden="true" /> {winner.userId === deck.viewerUserId ? "You earned" : name(winner.userId) + " earned"} one story point</strong>
        : <p>Read the answers together. Marking a favorite names its player and awards one point.</p>}
      {canManage && <button type="button" className="ghost-button" disabled={busy} onClick={() => void act({ type: "round.close" })}>
        {winner ? "End round" : "Finish without a point"}
      </button>}
    </div>
    <div className="round-grid" role="group" aria-label="Shuffled answers">
      {round.answers.map(({ id, face }, index) => <article className="round-card" key={id} data-highlight={winner?.answerId === id || undefined}>
        <CardArt back={deck.back} face={face} />
        <div>
          <h3>{index + 1}. {face.name}</h3>
          {"text" in face && face.text && <p>{face.text}</p>}
          {winner?.answerId === id && <strong><Star size={14} /> Favorite</strong>}
          {canManage && !winner && (favorite === id ? <div className="deck-line">
            <button type="button" className="primary-button" disabled={busy}
              onClick={() => void act({ type: "round.award", answerId: id })}>Confirm favorite</button>
            <button type="button" className="ghost-button" disabled={busy} onClick={() => choose(undefined)}>Cancel</button>
          </div> : <button type="button" className="ghost-button" disabled={busy} aria-label={"Choose favorite " + (index + 1) + " · " + face.name}
            onClick={() => choose(id)}><Star size={14} aria-hidden="true" /> Choose favorite</button>)}
        </div>
      </article>)}
    </div>
    <p>Revealed cards go to the discard pile when the round ends.</p>
  </>;
}

export function BlindRound(props: ScoreProps & { round: CardDeckRound; canPlay: boolean }) {
  const { round, busy } = props;
  return <section className="deck-play-area" aria-label="Blind round">
    <div className="deck-toolbar">
      <strong className="deck-line"><Feather size={16} aria-hidden="true" /> Blind round</strong>
      <span role="status">{busy ? "Saving…" : round.phase === "choosing" ? "Choosing privately" : "Answers shuffled and revealed"}</span>
    </div>
    <div className="deck-felt deck-round">
      <h3>{round.prompt}</h3>
      {round.phase === "choosing" ? <Choosing {...props} round={round} /> : <Answers {...props} round={round} />}
    </div>
    <RoundScores {...props} />
  </section>;
}
