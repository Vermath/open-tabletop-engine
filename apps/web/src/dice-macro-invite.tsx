import { isMacroPrompt } from "@open-tabletop/core";
import { Dices, Send } from "lucide-react";
import { useState } from "react";
import type { MacroEntry } from "./dice-macro-state.js";

export function DiceMacroInvite({ entry, busy, post }: {
  entry: MacroEntry; busy: boolean; post(prompt: string): void;
}) {
  const [text, setText] = useState("Make this roll when you’re ready.");
  const prompt = text.trim();
  const ready = isMacroPrompt(prompt);
  return <section className="macro-form" aria-label="Public roll invitation">
    <div className="macro-source">
      <h3>{entry.name}</h3>
      <code>{entry.formula}</code>
    </div>
    <label>Public prompt
      <textarea rows={2} maxLength={240} value={text} onChange={(event) => setText(event.target.value)} />
    </label>
    <div className="macro-result" role="status">
      <small>Public chat preview</small>
      {ready ? <><p>{prompt}</p><strong><Dices size={15} aria-hidden="true" /> Review {entry.name}</strong></>
        : <p>Write a short prompt without commands or inline rolls.</p>}
    </div>
    <p>Everyone in chat sees the prompt. People who can roll may review this version with their own choices, then roll publicly or for the GM. Posting the invitation rolls no dice.</p>
    <div className="macro-actions">
      <button type="button" disabled={!ready || busy} className="primary-button" onClick={() => post(prompt)}>
        <Send size={16} aria-hidden="true" />{busy ? "Posting…" : "Post invitation"}
      </button>
    </div>
  </section>;
}
