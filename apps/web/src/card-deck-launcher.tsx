import { t } from "./i18n.js";
import { usePaletteTarget } from "./palette-launch.js";
import type { CardDeck } from "@open-tabletop/core";
import { ArrowLeftRight, Spade } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import type { MutateCardDeck } from "./card-deck-actions.js";
import { tradeNeedsAnswer } from "./table-collection-preferences.js";
import "./card-deck-launcher.css";

const CardDeckDialog = lazy(() => import("./card-deck-dialog.js"));

export type CardDeckPanelProps = {
  draftKey?: string;
  choiceKey?: string;
  decks: CardDeck[];
  members: CampaignMemberInfo[];
  canManage: boolean;
  canPlay: boolean;
  mutate: MutateCardDeck;
};

export function CardDeckLauncher(props: CardDeckPanelProps) {
  const [open, setOpen] = useState(false);
  usePaletteTarget("cards", props.canManage || props.decks.length > 0, () => setOpen(true));
  if (!props.canManage && !props.decks.length) return null;
  const count = props.canPlay ? props.decks.reduce((sum, deck) => sum + deck.hand.length, 0) : 0;
  const trade = props.canPlay && props.decks.some((deck) => deck.trades?.some(tradeNeedsAnswer));
  return <>
    <button className="card-deck-launcher" aria-label={t("Card decks")} aria-haspopup="dialog" type="button" onClick={() => setOpen(true)}>
      <Spade size={14} fill="currentColor" aria-hidden="true" /> {t("Card decks")}
      {count > 0 && <strong aria-hidden="true">{count}</strong>}
      {trade && <ArrowLeftRight size={15} aria-hidden="true" />}
    </button>
    <span className="sr-only" role="status">{count === 1 ? t("1 card in your hand.") : count ? t("{0} cards in your hands.", count) : ""} {trade && t("A trade needs your choice.")}</span>
    {open && <Suspense fallback={<span role="status">{t("Opening decks…")}</span>}>
      <CardDeckDialog {...props} close={() => setOpen(false)} />
    </Suspense>}
  </>;
}
