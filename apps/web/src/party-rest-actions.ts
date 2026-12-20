import type { PartyRestCommand } from "@open-tabletop/api-contracts";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiPost } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import type { RestTable } from "./party-rest-state.js";

type Intent<C = PartyRestCommand> = C extends PartyRestCommand ? Omit<C, "expectedUserId"> : never;
type Attempt = { body: PartyRestCommand; key: string; accepted?: () => void };
export type RestSubmit = (intent: Intent, accepted?: () => void) => void;

/** A retry reuses the exact reviewed command. A failed refresh is not a failed write. */
export function usePartyRestAction({ seat, onRefresh }: RestTable) {
  const pending = useRef(false);
  const live = useRef(false);
  const [retry, setRetry] = useState<Attempt>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  async function run(attempt?: Attempt) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setIssue("");
    let accepted = false;
    let problem = "";
    if (attempt) {
      setRetry(undefined);
      try {
        await apiPost("/api/v1/campaigns/" + encodeURIComponent(seat.campaignId) + "/party-rest",
          attempt.body, { idempotencyKey: attempt.key });
        accepted = true;
      } catch (error) {
        if (error instanceof ApiError && error.status < 500) problem = error.message;
        else {
          problem = "Couldn’t confirm that request. Check the current rest before retrying.";
          if (live.current) setRetry(attempt);
        }
      }
      // Retire this exact device draft before waiting for the shared refresh,
      // even if the user already closed Table tools.
      if (accepted) attempt.accepted?.();
    }
    if (!live.current) return;
    try { await onRefresh(); }
    catch {
      if (!problem) problem = accepted ? "Rest updated. Refresh to see the new state." : "Couldn’t refresh the rest. Check your connection.";
    } finally {
      pending.current = false;
      if (live.current) {
        setBusy(false);
        setIssue(problem);
      }
    }
  }

  const send: RestSubmit = (intent, accepted) => void run({
    body: { ...intent, expectedUserId: seat.userId }, key: "party-rest-" + browserUuid(), accepted,
  });
  return { busy, issue, send, refresh: () => void run(), retry: retry && (() => void run(retry)) };
}
