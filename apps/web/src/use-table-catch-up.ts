import { useEffect, useMemo, useState } from "react";
import {
  advanceCursor, boardPosition, catchUpProjection, changesSince, loadPosition, savePosition,
  type CatchUpContext, type CatchUpCursor,
} from "./table-catch-up.js";

export function useTableCatchUp(context: CatchUpContext | undefined, serverNow: string) {
  const { member, snapshot, epoch, concealedRollIds, connected } = context ?? {};
  const view = useMemo(() => snapshot && member && concealedRollIds && epoch !== undefined
    ? catchUpProjection(snapshot, member, epoch, concealedRollIds) : undefined,
  [member, epoch, concealedRollIds, snapshot?.session, snapshot?.membershipScope, snapshot?.members, snapshot?.chat,
    snapshot?.rolls, snapshot?.journals, snapshot?.history, snapshot?.scenes, snapshot?.combats]);
  const position = useMemo(() => view && Number.isFinite(Date.parse(serverNow)) ? boardPosition(view, Date.parse(serverNow)) : undefined,
    [view, serverNow]);
  const [cursor, setCursor] = useState<CatchUpCursor>();
  const [saved, setSaved] = useState(true);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  const current = cursor?.key === view?.key ? cursor : undefined;
  const missed = useMemo(() => view && current && current.mode !== "live"
    ? changesSince(view, current.mark) : undefined, [view, current]);
  const pending = !!missed?.count;

  useEffect(() => {
    const hide = () => setVisible(false);
    const check = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", check);
    };
  }, []);

  useEffect(() => {
    if (!view || !position) return;
    if (!current) {
      setCursor({ key: view.key, mode: "away", mark: loadPosition(view.key) ?? position });
      return;
    }
    const next = advanceCursor(current, position, !!connected && visible, pending);
    if (next === current) return;
    if (next.mode === "live") setSaved(savePosition(view.key, position));
    setCursor(next);
  }, [view, current, position, pending, visible, connected]);

  if (!view || !position || !context || !current) return;
  return {
    context, view, missed, saved, pending,
    bookmarked: current.mode === "bookmark",
    since: current.mark.through,
    mark(mode: "live" | "bookmark") {
      if (!connected) return;
      setSaved(savePosition(view.key, position));
      setCursor({ key: view.key, mark: position, mode });
    },
  };
}

export type TableCatchUp = NonNullable<ReturnType<typeof useTableCatchUp>>;
