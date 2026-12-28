import { useEffect, useEffectEvent, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Snapshot } from "./api.js";
import type { usePlayerPresentation } from "./presentation.js";
import { realtimeReconnectDelayMs, startRealtimeConnection, type RealtimeUiState } from "./realtime-connection.js";
import { createRealtimeHandlers, type RealtimeApplyResult, type RealtimeReconcileScope } from "./realtime-refresh.js";
import { openingRealtime, parseRealtimePayload, realtimeSequenceDecision, reconnectEvents, updatePresenceRoster } from "./realtime-sequence.js";
import { errorMessage, formatDuration } from "./sheet-format.js";
import { tableCallLink } from "./table-call/link.js";
import { createTableSignals } from "./table-signals.js";

interface LiveConnectionOptions {
  connectionKey: string | null;
  snapshotReady: boolean;
  apiBase: string;
  campaignId: string;
  userId: string;
  sessionToken: string;
  selection: RefObject<{ sceneId: string; campaignId: string }>;
  sequence: RefObject<number>;
  presentation: ReturnType<typeof usePlayerPresentation>;
  setSnapshot: Dispatch<SetStateAction<Snapshot>>;
  setStatus: Dispatch<SetStateAction<string>>;
  refresh(): Promise<unknown>;
  reconcile(scopes: RealtimeReconcileScope[]): Promise<unknown>;
  handleBoardCaptureEvent(data: unknown): boolean;
  applyRealtimeEvent(data: unknown): RealtimeApplyResult;
}

/** A scene change and an updated render must not interrupt the live campaign socket. */
export function useLiveConnection(options: LiveConnectionOptions) {
  const { apiBase, campaignId, userId, sessionToken, connectionKey, selection, sequence, presentation, setSnapshot, setStatus } = options;
  const [realtimeUiState, setRealtimeUiState] = useState<RealtimeUiState>("idle");
  const callLink = useMemo(() => tableCallLink(campaignId), [connectionKey, campaignId, userId]);
  const tableSignals = useMemo(() => createTableSignals(campaignId, userId, setStatus, apiBase), [connectionKey, campaignId, userId, setStatus, apiBase]);
  // Realtime can connect before the campaign loads, or keep retrying while
  // the host is down. Leave startup errors and offline recovery actions intact.
  const report = useEffectEvent((next: SetStateAction<string>) => {
    if (options.snapshotReady) setStatus(next);
  });
  const refresh = useEffectEvent(options.refresh);
  const reconcile = useEffectEvent(options.reconcile);
  const handleBoardCaptureEvent = useEffectEvent(options.handleBoardCaptureEvent);
  const applyRealtimeEvent = useEffectEvent(options.applyRealtimeEvent);
  const receivePresentation = useEffectEvent(presentation.receive);
  const opening = useRef<{ receive(message: unknown): void; resume(): void }>(undefined);
  const phase = useEffectEvent((key: string) => key !== options.connectionKey ? "stale" : options.snapshotReady ? "ready" : "opening");
  useEffect(() => {
    if (!connectionKey) {
      setRealtimeUiState("idle");
      setStatus((current) => current.startsWith("Realtime") ? "Choose or create a campaign to open a live table" : current);
      return;
    }
    const key = connectionKey;
    let cancelled = false;
    let generation = 0;
    let retryTimer: number | undefined;
    let resyncing = false;
    const pendingEvents = reconnectEvents();
    let presenceSequence = 0;
    setRealtimeUiState("connecting");
    const realtimeHandlers = createRealtimeHandlers({
      refresh, reconcile, handleBoardCaptureEvent, applyRealtimeEvent, setStatus: report,
      onRefreshError: () => { if (!cancelled) report("Realtime refresh failed"); },
    });

    function invalidateSync() {
      opening.current = undefined;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      retryTimer = undefined;
      generation += 1;
      pendingEvents.clear();
      presenceSequence = 0;
      resyncing = false;
    }

    function beginSync(reason: string) {
      invalidateSync();
      resyncing = true;
      setRealtimeUiState("syncing");
      report(reason);
      void sync(generation, 0);
    }

    function finishOpen(reconnected: boolean, pending?: ReturnType<typeof openingRealtime>) {
      if (reconnected) return beginSync("Realtime reconnected - refreshing shared table state");
      const initial = pending?.afterSnapshot(sequence.current);
      if (initial?.needsRefresh) return beginSync("Catching up on changes made while opening the table");
      const presences = initial?.presences;
      if (presences) setSnapshot(current => current.membershipScope?.campaignId === campaignId ? { ...current, presences } : current);
      setRealtimeUiState("connected");
      void realtimeHandlers.onOpen(false);
    }

    function dispatch(message: unknown, raw: unknown) {
      const decision = realtimeSequenceDecision(message, sequence.current);
      if (decision.kind === "presence") {
        const { envelope } = decision;
        if (envelope.campaignId === selection.current.campaignId) {
          setSnapshot((current) => updatePresenceRoster(current, envelope));
          if (decision.needsRefresh) {
            if (resyncing) presenceSequence = Math.max(presenceSequence, envelope.eventSequence!);
            else beginSync("Catching up on changes made while opening the table");
          }
        }
        return;
      }
      if (decision.kind === "duplicate") return;
      if (resyncing) {
        pendingEvents.receive(raw);
        return;
      }
      if (decision.kind === "gap") {
        beginSync(`Realtime event gap detected (${decision.expectedSequence}-${decision.sequence - 1}) - refreshing shared table state`);
        return;
      }
      if (decision.kind === "contiguous") sequence.current = decision.sequence;
      realtimeHandlers.onMessage(decision.event);
    }

    async function sync(run: number, attempt: number): Promise<void> {
      try {
        // A busy table doesn't need a quiet interval. Only a missing event,
        // invalidated projection or overflow needs a second full read.
        for (;;) {
          await realtimeHandlers.onOpen(true);
          if (cancelled || generation !== run || phase(key) === "stale") return;
          const caughtUp = pendingEvents.drain(sequence.current, realtimeHandlers.onMessage);
          sequence.current = caughtUp.sequence;
          const needsRefresh = caughtUp.needsRefresh || presenceSequence > caughtUp.sequence;
          presenceSequence = 0;
          if (!needsRefresh) break;
        }
        resyncing = false;
        setRealtimeUiState("connected");
        report("Realtime connected and synced");
      } catch (error) {
        if (cancelled || generation !== run) return;
        const delay = realtimeReconnectDelayMs(attempt);
        report(`Realtime refresh failed: ${errorMessage(error)}. Retrying in ${formatDuration(delay)}.`);
        retryTimer = window.setTimeout(() => void sync(run, attempt + 1), delay);
      }
    }

    const stop = startRealtimeConnection({
      apiBase, origin: window.location.origin, campaignId, sessionToken,
      activeSceneId: () => selection.current.sceneId || undefined,
      onOpen: ({ reconnected, dismissPresentation, sendSignal, sendCall }) => {
        if (cancelled || phase(key) === "stale") return;
        presentation.connect(dismissPresentation);
        tableSignals.connect(sendSignal);
        callLink.connect(sendCall);
        if (phase(key) === "ready") return finishOpen(reconnected);
        const pending = openingRealtime(campaignId);
        opening.current = { receive: pending.receive, resume: () => finishOpen(reconnected, pending) };
        setRealtimeUiState("syncing");
      },
      onMessage: (data) => {
        if (cancelled || phase(key) === "stale") return;
        const message = parseRealtimePayload(data);
        if (callLink.receive(message) || tableSignals.receive(message, resyncing || !!opening.current) || receivePresentation(message)) return;
        if (opening.current) return opening.current.receive(message);
        dispatch(message, data);
      },
      onUnavailable: () => {
        if (cancelled) return;
        setRealtimeUiState("reconnecting");
        presentation.disconnect();
        tableSignals.disconnect();
        callLink.disconnect();
        invalidateSync();
        report("Realtime unavailable - reconnecting");
      },
    });
    return () => {
      cancelled = true;
      invalidateSync();
      presentation.disconnect();
      tableSignals.disconnect();
      callLink.disconnect();
      realtimeHandlers.dispose();
      stop();
    };
  }, [connectionKey, tableSignals, callLink]);
  useEffect(() => {
    if (!options.snapshotReady || !opening.current) return;
    const { resume } = opening.current;
    opening.current = undefined;
    resume();
  }, [connectionKey, options.snapshotReady]);
  return { realtimeUiState, tableSignals, callLink };
}
