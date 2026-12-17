import type { CustomCard } from "@open-tabletop/core";
import { Download } from "lucide-react";
import { useMemo, useState } from "react";
import { downloadCardPreset, maxCards, maxPresetBytes, parseCardPreset } from "./card-deck-preset.js";
import { errorMessage } from "./sheet-format.js";

export function CardPresetExport({ name, cards, disabled }: { name: string; cards: CustomCard[]; disabled: boolean }) {
  return <div className="deck-flow">
    <div className="deck-line">
      <button className="ghost-button" type="button" disabled={disabled} onClick={() => downloadCardPreset(name, cards, "csv")}><Download size={14} /> Export CSV</button>
      <button className="ghost-button" type="button" disabled={disabled} onClick={() => downloadCardPreset(name, cards, "tsv")}><Download size={14} /> Export TSV</button>
    </div>
    <p>Exports include the card designs and copy counts only.</p>
  </div>;
}

export function CardPresetImport({ retained, add }: { retained: number; add(cards: CustomCard[], replace: boolean): void }) {
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<"csv" | "tsv">();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const preview = useMemo(() => {
    try {
      const cards = parseCardPreset(source, format);
      return { cards, count: cards.reduce((sum, card) => sum + card.copies, 0) };
    } catch (cause) { return { error: errorMessage(cause) }; }
  }, [source, format]);

  async function load(file: File) {
    setReading(true);
    setError("");
    try {
      if (file.size > maxPresetBytes) throw new Error("Choose a file up to 256 KiB.");
      const text = await file.text();
      if (!text.trim()) throw new Error("That file is empty.");
      setFormat(/\.csv$/i.test(file.name) ? "csv" : /\.tsv$/i.test(file.name) ? "tsv" : undefined);
      setSource(text);
    } catch (cause) { setSource(""); setError(errorMessage(cause)); }
    finally { setReading(false); }
  }
  function commit(replace: boolean) {
    if (preview.cards?.length) add(preview.cards, replace);
    setSource("");
    setFormat(undefined);
  }

  return <details className="deck-paste">
    <summary>Import cards or paste a list</summary>
    <label>CSV, TSV or text file
      <input type="file" accept=".csv,.tsv,.txt,text/plain,text/csv,text/tab-separated-values" disabled={reading} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void load(file);
        event.target.value = "";
      }} />
    </label>
    <p>Use the header <code>name,text,symbol,copies</code> for CSV. Plain text accepts one name per line with optional text after a vertical bar.</p>
    <label>Card list<textarea rows={4} value={source} maxLength={maxPresetBytes} disabled={reading}
      onChange={(event) => { setSource(event.target.value); setError(""); if (!event.target.value) setFormat(undefined); }}
      placeholder={"Dawn | Recover a memory.\nDusk | Lose your way."} /></label>
    {(error || preview.error) && <p role="alert">{error || preview.error}</p>}
    {Boolean(preview.count) && <>
      <p role="status">{preview.cards!.length} designs · {preview.count} cards including copies. Save the deck to keep changes.</p>
      <div className="deck-line">
        <button className="ghost-button" type="button" disabled={reading || retained + preview.count! > maxCards} onClick={() => commit(false)}>Add to draft</button>
        {retained > 0 && <button className="ghost-button" type="button" disabled={reading} onClick={() => commit(true)}>Replace draft cards</button>}
      </div>
    </>}
  </details>;
}
