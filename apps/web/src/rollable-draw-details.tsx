import { rollableTableLimits as limits, tableResultKey } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { ChatMessage, RollableTable } from "@open-tabletop/core";
import { useState } from "react";
import { linkKey, type TableLinks, type TableTarget } from "./rollable-table-links.js";

type Draw = NonNullable<ChatMessage["tableDraws"]>[number];
type DrawDetail = { draw: Draw; target?: TableTarget };

function validTicket(draw: Draw) {
  return typeof draw?.tableId === "string" && draw.tableId.length > 0 &&
    typeof draw.tableUpdatedAt === "string" && draw.tableUpdatedAt.length > 0 &&
    Number.isInteger(draw.entryIndex) && draw.entryIndex >= 0 && draw.entryIndex < limits.rows &&
    Number.isInteger(draw.ticketCount) && draw.ticketCount >= 1 && draw.ticketCount <= limits.rows * limits.weight &&
    Number.isInteger(draw.ticket) && draw.ticket >= 1 && draw.ticket <= draw.ticketCount;
}

// Match the original row, not the first entry with similar text. A Unique
// draw removes every spelling of the winning result from the next pool.
function matchingEntry(table: RollableTable, draw: Draw, excluded: Set<string>) {
  if (table.id !== draw.tableId || table.updatedAt !== draw.tableUpdatedAt) return;
  let count = 0;
  let hit = false;
  for (const [index, entry] of table.entries.entries()) {
    if (excluded.size && excluded.has(tableResultKey(entry))) continue;
    if (index === draw.entryIndex && count < draw.ticket && draw.ticket <= count + entry.weight) hit = true;
    count += entry.weight;
  }
  if (hit && count === draw.ticketCount) return table.entries[draw.entryIndex];
}

export function drawDetails(message: ChatMessage, links?: TableLinks): DrawDetail[] {
  const draws = message.tableDraws;
  if (message.type !== "system" || !Array.isArray(draws) || !draws.length || draws.length > limits.unique ||
      message.rollableTableId !== draws[0]?.tableId || !draws.every(validTicket)) return [];
  const unique = draws.length > 1 && draws.every(draw => draw.tableId === message.rollableTableId);
  if (!unique && (draws.length > limits.linked + 1 || new Set(draws.map(draw => draw.tableId)).size !== draws.length)) return [];
  const excluded = new Set<string>();
  return draws.map((draw, i) => {
    // Recorded tickets outlive the table. Links depend on live access and
    // the exact revision. A missing Mix companion doesn't invalidate others.
    if (links?.campaignId !== message.campaignId || (unique && excluded.size !== i)) return { draw };
    const table = links.table(draw.tableId);
    if (!table || (message.visibility === "public" && table.visibility !== "public")) return { draw };
    const entry = matchingEntry(table, draw, excluded);
    if (unique && entry) excluded.add(tableResultKey(entry));
    return { draw, target: entry?.link && links.get(entry.link) };
  });
}

function LinkedRecord({ record }: { record: TableTarget }) {
  const [open, setOpen] = useState(false);
  return <details className="table-draw-record" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{record.label}</summary>
    {open && <p dir="auto">{record.description}</p>}
  </details>;
}

export function TableDrawDetails({ message, links }: { message: ChatMessage; links?: TableLinks }) {
  const [open, setOpen] = useState(false);
  const rows = drawDetails(message, open ? links : undefined);
  if (!rows.length) return null;
  return <details className="table-draw-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Draw details</summary>
    {open && <ol aria-label="Table draw rolls">{rows.map(({ draw, target }, index) =>
      <li key={index}>
        <div><strong>{draw.ticketCount === 1 ? "Guaranteed" : "d" + draw.ticketCount + " → " + draw.ticket}</strong>
          <span>{rows.length > 1 && "Pick " + (index + 1) + " · "}Row {draw.entryIndex + 1}</span></div>
        {target && <LinkedRecord key={linkKey(target.link)} record={target} />}
      </li>)}</ol>}
  </details>;
}
