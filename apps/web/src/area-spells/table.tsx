import { lazy, useMemo, useState, type ReactNode } from "react";
import type { CampaignMemberInfo } from "../api.js";
import { CombatZoneTable } from "../combat-zones/launcher.js";
import { DeferredPanel } from "../deferred-panels.js";
import { OpportunityTable, type OpportunityLaunch } from "../opportunities/launcher.js";
import { rulesReviewSeat } from "../rules-review-seat.js";
import { pendingReactions, SpellTable, type SpellLaunch } from "./launcher.js";
import type { CastTable } from "./types.js";

const SpellDialog = lazy(() => import("./dialog.js"));
const OpportunityDialog = lazy(() => import("../opportunities/dialog.js"));
const ZoneDialog = lazy(() => import("../combat-zones/dialog.js"));

type Props = Omit<CastTable, "seat"> & { seat?: CampaignMemberInfo; epoch: number; children: ReactNode };
type Open = { scope: string } & (
  | { kind: "area spells"; launch?: SpellLaunch }
  | { kind: "opportunity attacks"; launch?: OpportunityLaunch }
  | { kind: "watched areas"; annotationId?: string }
);

/** One dialog per table. Any change of identity, permissions or scene
 * retires the open review before the replacement snapshot can render. */
export function AreaSpellTable({ seat, epoch, children, ...table }: Props) {
  const [open, setOpen] = useState<Open>();
  const scope = rulesReviewSeat(seat) ? JSON.stringify([epoch, seat.campaignId, seat.userId, seat.id, seat.updatedAt,
    seat.role, seat.permissions, table.scene?.id]) : undefined;
  if (open && open.scope !== scope) setOpen(undefined);
  const pending = table.snapshot.areaSpells?.filter(row => row.campaignId === seat?.campaignId) ?? [];
  const count = pending.length;
  const replies = pending.reduce((sum, entry) => sum + pendingReactions(entry), 0);
  const spells = useMemo(() => scope ? {
    pending: count, replies, open: (launch?: SpellLaunch) => setOpen({ kind: "area spells", scope, launch }),
  } : undefined, [scope, count, replies]);

  const combat = table.snapshot.combats.find(row => row.active && row.campaignId === seat?.campaignId);
  const player = seat?.role === "player";
  const userId = seat?.permissions.includes("token.move") && seat.userId;
  const turn = combat?.combatants[combat.turnIndex];
  const turnTokenId = turn && !turn.defeated && (!combat?.turnPresentation || combat.turnPresentation.currentCombatantId === turn.id)
    ? turn.tokenId : undefined;
  const opportunities = table.snapshot.opportunityAttacks?.filter(row => row.campaignId === seat?.campaignId) ?? [];
  const waitingTokenId = opportunities.find(row => row.mine)?.moverTokenId;
  const reactions = useMemo(() => scope && userId ? {
    count: opportunities.length, userId, player, turnTokenId, combatUpdatedAt: combat?.updatedAt, waitingTokenId,
    open: (launch?: OpportunityLaunch) => setOpen({ kind: "opportunity attacks", scope, launch }),
  } : undefined, [scope, opportunities.length, userId, player, turnTokenId, combat?.updatedAt, waitingTokenId]);

  const zones = table.snapshot.combatZones?.filter(row => row.review) ?? [];
  const triggers = zones.reduce((sum, row) => sum + (row.review?.pending.length ?? 0), 0);
  const live = !!combat && !player;
  const watches = useMemo(() => scope ? {
    live, count: zones.length, triggers, open: (annotationId?: string) => setOpen({ kind: "watched areas", scope, annotationId }),
  } : undefined, [scope, live, zones.length, triggers]);

  const close = () => setOpen(undefined);
  const current = seat && open && open.scope === scope ? { ...table, seat } : undefined;
  return <SpellTable.Provider value={spells}>
    <CombatZoneTable.Provider value={watches}>
      <OpportunityTable.Provider value={reactions}>{children}</OpportunityTable.Provider>
    </CombatZoneTable.Provider>
    {open && current && <DeferredPanel label={open.kind}>
      {open.kind === "area spells" ? <SpellDialog key={scope} table={current} pending={pending} launch={open.launch} close={close} />
        : open.kind === "watched areas" ? <ZoneDialog key={scope} table={current} annotationId={open.annotationId} close={close} />
        : <OpportunityDialog key={scope} table={current} pending={opportunities} launch={open.launch} close={close} />}
    </DeferredPanel>}
  </SpellTable.Provider>;
}
