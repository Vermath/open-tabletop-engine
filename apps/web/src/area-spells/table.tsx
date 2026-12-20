import { lazy, useMemo, useState, type ReactNode } from "react";
import type { CampaignMemberInfo } from "../api.js";
import { rulesReviewSeat as eligible } from "../rules-review-seat.js";
import { DeferredPanel } from "../deferred-panels.js";
import { pendingReactions, SpellTable, type SpellLaunch } from "./launcher.js";
import type { CastTable } from "./types.js";

const Dialog = lazy(() => import("./dialog.js"));

type Props = Omit<CastTable, "seat"> & { seat?: CampaignMemberInfo; epoch: number; children: ReactNode };

export function AreaSpellTable({ seat, epoch, children, ...table }: Props) {
  const [open, setOpen] = useState<{ scope: string; launch?: SpellLaunch }>();
  const scope = eligible(seat) ? JSON.stringify([epoch, seat.campaignId, seat.userId, seat.id, seat.updatedAt,
    seat.role, seat.permissions, table.scene?.id]) : undefined;
  if (open && open.scope !== scope) setOpen(undefined);
  const pending = table.snapshot.areaSpells?.filter(row => row.campaignId === seat?.campaignId) ?? [];
  const count = pending.length;
  const replies = pending.reduce((sum, entry) => sum + pendingReactions(entry), 0);
  const value = useMemo(() => scope ? {
    pending: count, replies, open: (launch?: SpellLaunch) => setOpen({ scope, launch }),
  } : undefined, [scope, count, replies]);

  return <SpellTable.Provider value={value}>
    {children}
    {open && open.scope === scope && seat && <DeferredPanel label="area spells">
      <Dialog key={scope} table={{ ...table, seat }} pending={pending} launch={open.launch} close={() => setOpen(undefined)} />
    </DeferredPanel>}
  </SpellTable.Provider>;
}
