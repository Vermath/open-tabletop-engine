import type { TablePoll, TablePollResult } from "@open-tabletop/api-contracts";
import { Check, CircleCheck, Hourglass, LockKeyhole, Plus, UsersRound, Vote, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { activityKey, useTableDraft, validPollDraft } from "./table-tool-drafts.js";
import { ToolRing, type TableQuestionControls } from "./table-tools-common.js";
import { tableTarget } from "./table-tools-state.js";

export function ReadyCheckPanel({ tools, players, playerId, canManage, busy, send }: TableQuestionControls) {
  const check = tools.readyCheck;
  const responses = new Map(check?.responses.map((row) => [row.userId, row]));
  const myAnswer = playerId ? responses.get(playerId) : undefined;
  const ready = players.filter(({ id }) => responses.get(id)?.answer === "ready").length;
  const waiting = players.filter(({ id }) => responses.get(id)?.answer === "wait").length;
  const complete = players.length > 0 && ready === players.length;
  const summary = check?.closedAt ? "Check ended" : complete ? "Everyone is ready" : "Ready check";
  const description = !check
    ? canManage ? "Ask the players if they’re ready to continue." : "You’ll see the GM’s next ready check here."
    : waiting ? waiting + (waiting === 1 ? " player needs" : " players need") + " a moment."
    : ready + " of " + players.length + " ready.";

  return <div className="table-tools-stack">
    <div className="table-tools-callout">
      <ToolRing value={ready} max={players.length} color={waiting ? "gold" : "jade"}>
        {check ? <strong>{ready}/{players.length}</strong> : <UsersRound size={30} aria-hidden="true" />}
      </ToolRing>
      <div className="table-tools-stack">
        <div aria-live="polite"><h3>{summary}</h3><p>{description}</p></div>
        {canManage && <div>
          {!check ? <button type="button" className="primary-button" disabled={busy}
            onClick={() => void send({ action: "ready.start", expectedUpdatedAt: tools.updatedAt })}>Start ready check</button>
            : <button type="button" className="ghost-button" disabled={busy}
              onClick={() => void send({ action: check.closedAt ? "ready.dismiss" : "ready.close", ...tableTarget(check) })}>
              {check.closedAt ? "Dismiss check" : "Close check"}
            </button>}
        </div>}
      </div>
    </div>
    {playerId && check && !check.closedAt && <div className="table-tools-stack">
      <div className="table-tools-buttons" role="group" aria-label="Your answer">
        {(["ready", "wait"] as const).map((answer) => <button key={answer} type="button" disabled={busy}
          aria-pressed={myAnswer?.answer === answer} className="ghost-button" data-answer={answer}
          onClick={() => { if (myAnswer?.answer !== answer) void send({ action: "ready.answer", id: check.id, answer, expectedUpdatedAt: myAnswer?.updatedAt ?? null }); }}>
          {answer === "ready" ? <><CircleCheck size={17} aria-hidden="true" /> Ready</> : <><Hourglass size={17} aria-hidden="true" /> Wait</>}
        </button>)}
      </div>
      <p>The table sees your answer. You can change it until the check ends.</p>
    </div>}
    <section aria-label="Player responses">
      <h4>Players · {players.length}</h4>
      {!players.length && <p>Players can answer as they join the table.</p>}
      <ul className="table-ready-roster">
        {players.map(({ id, name }) => {
          const answer = responses.get(id)?.answer;
          return <li key={id}>
            <span>{name}{id === playerId && <small> (you)</small>}</span>
            {check && <span data-answer={answer}>
              {answer === "ready" ? <><Check size={15} aria-hidden="true" /> Ready</>
                : answer === "wait" ? <><Hourglass size={14} aria-hidden="true" /> Wait</> : check.closedAt ? "No reply" : "Pending"}
            </span>}
          </li>;
        })}
      </ul>
    </section>
  </div>;
}

function NewPoll(controls: TableQuestionControls) {
  const { tools, busy, send } = controls;
  const { draft, update, reset, notice } = useTableDraft(activityKey(controls, "table-poll"),
    { question: "", choices: ["", ""], concealed: false }, validPollDraft, busy);
  const { question, choices, concealed } = draft;
  const options = useRef<(HTMLInputElement | null)[]>([]);
  const answers = choices.map((item) => item.trim().toLowerCase());
  const duplicate = answers.some((answer, index) => answer && answers.indexOf(answer) !== index);
  const complete = !!question.trim() && answers.every(Boolean) && !duplicate;
  return <form className="table-tools-stack" onSubmit={async (event) => {
    event.preventDefault();
    if (!busy && complete && await send({ action: "poll.start", question, choices, concealed, expectedUpdatedAt: tools.updatedAt })) reset();
  }}>
    <label>Question<input value={question} maxLength={160} placeholder="Which route should we take?" required disabled={busy}
      onChange={(event) => update({ question: event.target.value })} /></label>
    <div className="table-poll-options">
      {choices.map((choice, index) => <div className="table-option-field" key={index}>
        <span aria-hidden="true">{String.fromCharCode(65 + index)}</span>
        <input aria-label={"Option " + (index + 1)} value={choice} required maxLength={80} disabled={busy} ref={(el) => { options.current[index] = el; }}
          placeholder={index === 0 ? "Across the moor" : index === 1 ? "Through the pass" : "Another option"}
          onChange={(event) => update({ choices: choices.map((item, i) => i === index ? event.target.value : item) })} />
        {choices.length > 2 && <button type="button" className="icon-button" disabled={busy} aria-label={"Remove option " + (index + 1)}
          onClick={() => {
            const next = choices.filter((_, i) => index !== i);
            update({ choices: next });
            options.current[Math.min(index, next.length - 1)]?.focus();
          }}><X size={16} aria-hidden="true" /></button>}
      </div>)}
      {duplicate && <p role="alert">Each option needs different text.</p>}
      {choices.length < 6 && <button type="button" className="ghost-button table-add-option" disabled={busy}
        onClick={() => {
          update({ choices: [...choices, ""] });
          requestAnimationFrame(() => options.current[choices.length]?.focus());
        }}><Plus size={15} aria-hidden="true" /> Add option</button>}
    </div>
    <div className="table-vote-visibility">
      <label><input type="checkbox" disabled={busy} checked={concealed} onChange={(event) => update({ concealed: event.target.checked })} /> Conceal votes</label>
      <p>{concealed ? "Closing the poll reveals totals without names. Small groups may still be able to infer choices." : "Everyone at the table can see each player’s choice."}</p>
    </div>
    <button type="submit" className="primary-button" disabled={busy || !complete}><Vote size={16} aria-hidden="true" /> Start poll</button>
    {notice}
  </form>;
}

function PollChoices({ question, counts, choices, voters, myChoice, vote, busy }: {
  question: string;
  counts?: number[];
  choices: string[];
  voters?: string[][];
  myChoice?: number;
  vote?: (index: number) => void;
  busy?: boolean;
}) {
  const total = counts?.reduce((sum, value) => sum + value, 0) ?? 0;
  const id = useId();
  return <ul className="table-poll-options" aria-label={question}>
    {choices.map((choice, index) => {
      const selected = index === myChoice;
      const count = counts?.[index];
      const result = <>
        {count !== undefined && total > 0 && <span className="table-poll-fill" style={{ width: 100 * count / total + "%" }} />}
        <span className="table-option-code" aria-hidden="true">{selected ? <Check size={16} /> : String.fromCharCode(65 + index)}</span>
        <span>{choice}</span>
        {count !== undefined && <strong>{count}</strong>}
      </>;
      return <li key={index}>
        {vote ? <button type="button" className="table-poll-choice" aria-label={"Vote for " + choice}
          aria-describedby={count === undefined ? undefined : id + index} aria-pressed={selected} disabled={busy}
          onClick={() => { if (!selected) vote(index); }}>{result}</button>
          : <div className="table-poll-choice">{result}</div>}
        {count !== undefined && <p id={id + index}>
          <span className="sr-only">{count} {count === 1 ? "vote" : "votes"}</span>{voters?.[index]?.join(", ")}
        </p>}
      </li>;
    })}
  </ul>;
}

function ActivePoll({ poll, controls }: { poll: TablePoll; controls: TableQuestionControls }) {
  const { players, playerId, busy, canManage, send } = controls;
  const names = new Map(players.map((row) => [row.id, row.name]));
  const voters = poll.votes ? poll.choices.map((_, i) => poll.votes!.filter(({ choice }) => choice === i).map(({ userId }) => names.get(userId) ?? "Player")) : undefined;
  const vote = (choice: number) => { void send({ action: "poll.vote", id: poll.id, choice, expectedUpdatedAt: poll.myVote?.updatedAt ?? null }); };
  return <div className="table-tools-stack">
    <div className="table-tools-meta" aria-live="polite">
      <span>{poll.concealed ? <LockKeyhole size={14} aria-hidden="true" /> : <UsersRound size={15} aria-hidden="true" />}
        {poll.closedAt ? "Poll closed" : poll.concealed ? "Concealed votes" : "Voting by name"}
      </span>
      <span>{poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}</span>
    </div>
    <h3>{poll.question}</h3>
    {poll.concealed && <p>{poll.closedAt ? "Only totals were kept." : "Totals appear at close. In small groups, they can reveal individual choices."}</p>}
    <PollChoices {...poll} voters={voters} myChoice={poll.myVote?.choice} busy={busy} vote={playerId && !poll.closedAt ? vote : undefined} />
    {poll.myVote && !poll.closedAt && <p role="status">
      <span className="sr-only">You chose {poll.choices[poll.myVote.choice]}. </span>Vote saved. You can change it until the poll closes.
    </p>}
    {canManage && <button type="button" className="ghost-button" disabled={busy}
      onClick={() => void send({ action: poll.closedAt ? "poll.dismiss" : "poll.close", ...tableTarget(poll) })}>
      {poll.closedAt ? "Save totals and dismiss" : "Close poll"}
    </button>}
  </div>;
}

function PastPoll({ result }: { result: TablePollResult }) {
  return <details><summary>{result.question}</summary><PollChoices {...result} /></details>;
}

export function PollPanel(controls: TableQuestionControls) {
  const { tools, canManage, busy, send } = controls;
  const [confirm, setConfirm] = useState(false);
  return <div className="table-tools-stack">
    {tools.poll ? <ActivePoll poll={tools.poll} controls={controls} />
      : canManage ? <NewPoll {...controls} />
      : <div className="table-tools-empty"><Vote size={30} aria-hidden="true" /><h3>No open poll</h3><p>Questions from the GM will appear here.</p></div>}
    {!!tools.recentPolls.length && <section className="table-poll-history" aria-label="Recent results">
      <h4>Recent results</h4>
      <p>The last five saved polls keep totals only.</p>
      {tools.recentPolls.map((result) => <PastPoll key={result.id} result={result} />)}
      {canManage && (confirm ? <div className="table-tools-buttons">
        <button type="button" className="ghost-button" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="ghost-button table-danger" disabled={busy} onClick={async () => {
          if (await send({ action: "poll.clearHistory", expectedUpdatedAt: tools.updatedAt })) setConfirm(false);
        }}>Delete saved results</button>
      </div> : <button type="button" className="ghost-button" onClick={() => setConfirm(true)}>Clear history</button>)}
    </section>}
  </div>;
}
