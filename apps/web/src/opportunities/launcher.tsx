import type { OpportunityCommand } from "@open-tabletop/core";
import { Shield } from "lucide-react";
import { createContext, useContext } from "react";

export type OpportunityLaunch = Omit<Extract<OpportunityCommand, { action: "review" }>, "expectedUserId" | "action">;

export const OpportunityTable = createContext<{
  count: number;
  userId: string;
  player: boolean;
  turnTokenId?: string;
  combatUpdatedAt?: string;
  waitingTokenId?: string;
  open(launch?: OpportunityLaunch): void;
} | undefined>(undefined);

export function PendingOpportunities() {
  const table = useContext(OpportunityTable);
  if (!table?.count) return null;
  const label = "Opportunity attacks · " + table.count;
  return <button className="primary-button spell-inbox" type="button" aria-haspopup="dialog"
    aria-label={label} title={label} aria-live="polite" onClick={() => table.open()}>
    <Shield size={15} aria-hidden="true" /><span>Reactions</span>{table.count}
  </button>;
}
