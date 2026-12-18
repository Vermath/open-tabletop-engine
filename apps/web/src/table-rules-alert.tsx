import type { TableRules } from "@open-tabletop/api-contracts";
import { Workflow, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ruleActivity } from "./table-rules-state.js";

/** The first snapshot may contain a long history. Announce only new decisions and outcomes. */
export function TableRuleAlert({ board, muted, open }: { board: TableRules; muted: boolean; open(): void }) {
  const previous = useRef(board);
  const [activity, setActivity] = useState<ReturnType<typeof ruleActivity>>();
  useEffect(() => {
    const next = ruleActivity(previous.current, board);
    previous.current = board;
    if (muted) setActivity(undefined);
    else if (next) setActivity(next);
    else setActivity((current) => {
      if (!current || board.pending.some((item) => item.id === current.id) || board.history.some((item) => item.id === current.id)) return current;
      return undefined;
    });
  }, [board, muted]);
  useEffect(() => {
    if (!activity) return;
    const timeout = window.setTimeout(() => setActivity(undefined), 9000);
    return () => window.clearTimeout(timeout);
  }, [activity]);
  if (!activity || muted) return null;
  return createPortal(<div className="table-rule-alert">
    <button type="button" onClick={open}>
      <Workflow size={18} aria-hidden="true" />
      <span role="status"><strong>{activity.title}</strong><span>{activity.detail}</span></span>
    </button>
    <button type="button" className="icon-button" aria-label="Dismiss rule notification" onClick={() => setActivity(undefined)}>
      <X size={16} aria-hidden="true" />
    </button>
  </div>, document.body);
}
