import { useEffect, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { campaignSearchAnchorId } from "./campaign-search-navigation.js";
import { seatStorageScope } from "./table-seat.js";

type ChatTarget = { kind: "item"; id: string } | { kind: "latestRoll" };
export type ChatDestination = ChatTarget & {
  done(found: boolean): void;
};

/** A workspace switch can remount the stream. Keep the request
 * only until it is rendered or the user leaves the destination or seat. */
export function useChatNavigation(seat: CampaignMemberInfo | undefined, epoch: number, visible: boolean, localDemo: boolean, select: () => void) {
  const scope = seat?.permissions.includes("chat.read") ? JSON.stringify([epoch, ...seatStorageScope(seat)]) : undefined;
  const [pending, setPending] = useState<ChatDestination & { scope: string }>();
  const activeScope = localDemo ? "demo" : scope;
  const destination = visible && activeScope === pending?.scope ? pending : undefined;
  useEffect(() => {
    if (pending && !destination) setPending(undefined);
  }, [pending, destination]);

  function open(target: ChatTarget, report?: (found: boolean) => void) {
    select();
    if (!activeScope || localDemo !== (target.kind === "latestRoll")) return;
    const request = {
      ...target,
      scope: activeScope,
      done(found: boolean) {
        setPending(current => current === request ? undefined : current);
        report?.(found);
      },
    };
    setPending(request);
  }

  function openChatItem(kind: "chat" | "roll", id: string, report?: (found: boolean) => void) {
    open({ kind: "item", id: campaignSearchAnchorId(kind, id) }, report);
  }

  return { destination, openChatItem, openRollLog: () => open({ kind: "latestRoll" }) };
}
