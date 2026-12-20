import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage, DiceMacro, DiceRoll } from "@open-tabletop/core";
import { parseDiceMacro } from "@open-tabletop/dice-engine";
import { apiDelete, apiPatch, apiPost, baseUrl, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { DeferredPanel, LazyDiceMacroPanel } from "./deferred-panels.js";
import { tableDraftKey } from "./table-device.js";
import {
  addPersonalMacros, currentPersonalMacro, findMacro, invitedMacro, macroKey, macroPalette, macroReference, macroSeat, macroVisibility, normalizeMacro, personalMacroKey, privateMacro, publicCampaignMacro,
  personalLibrary, prepareMacroRoll, repairPersonalLibrary, updatePersonalMacros, type MacroControls, type MacroEntry,
  type MacroRoll, type MacroScreen, type MacroUpdate,
} from "./dice-macro-state.js";
import type { TableOutbox } from "./table-outbox.js";
import { hotbarStoragePrefix } from "./personal-hotbar-state.js";
import type { WorkspaceRequests } from "./use-workspace-requests.js";

interface MacroOptions extends Pick<WorkspaceRequests,
  "beginAppendMutation" | "completeAppendMutation" | "runWorkspaceBoundAction" | "workspaceRequestIsCurrent"> {
  enabled: boolean;
  campaignId: string;
  userId: string;
  snapshot: Snapshot;
  selectedActorId?: string;
  diceFormula: string;
  diceVisibility: DiceRoll["visibility"];
  outbox: TableOutbox;
  refresh(): Promise<unknown>;
  setStatus(status: string): void;
  setRollStatusAfterDiceReveal(roll: DiceRoll, result: string): void;
}

interface Launch { identity: string; screen: MacroScreen; onRolled?: () => void }

export function useDiceMacros(options: MacroOptions) {
  const { campaignId, userId, snapshot, diceVisibility, diceFormula, enabled } = options;
  const epoch = getSessionTransportEpoch();
  const seat = useMemo(() => enabled ? macroSeat(snapshot, campaignId, userId, epoch) : undefined,
    [campaignId, userId, epoch, enabled, snapshot.membershipScope, snapshot.session, snapshot.members, snapshot.actors, snapshot.diceMacros]);
  const key = personalMacroKey(baseUrl, campaignId, userId);
  const identity = seat ? JSON.stringify([key, epoch, seat.member.id, seat.member.createdAt, seat.member.role, seat.canManage, seat.canInvite, seat.canRespond]) : "";
  const [version, setVersion] = useState(0);
  const [launch, setLaunch] = useState<Launch>();
  const [pending, setPending] = useState("");
  const sending = useRef("");
  const library = useMemo(() => identity ? personalLibrary(key) : undefined, [key, identity, version]);
  const entries = useMemo(() => seat && library ? [...library.entries, ...seat.entries] : [], [library, seat]);
  useEffect(() => {
    setLaunch((current) => current?.identity === identity ? current : undefined);
    if (!identity) return;
    function reload(event: StorageEvent) {
      if (!event.key || event.key === key) setVersion((value) => value + 1);
    }
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [identity, key]);

  function assertCurrent() {
    if (!identity || getSessionTransportEpoch() !== epoch || !options.workspaceRequestIsCurrent(campaignId, userId)) {
      throw new Error("The campaign or account changed. Reopen Macros.");
    }
  }

  async function submit(task: () => Promise<void>) {
    assertCurrent();
    if (sending.current === identity) throw new Error("Please wait for the current macro action to finish.");
    sending.current = identity;
    setPending(identity);
    try { await task(); }
    finally {
      if (sending.current === identity) {
        sending.current = "";
        setPending("");
      }
    }
  }

  async function saveCurrentDiceFormula(update: MacroUpdate, onAccepted?: () => void) {
    const { fields, source, scope } = update;
    if (source && source.scope !== scope) throw new Error("Reopen this macro to make changes.");
    const payload = fields && normalizeMacro(fields);
    await submit(async () => {
      if (scope === "device") {
        try {
          updatePersonalMacros(key, source, payload);
        } catch (error) {
          if (error instanceof DOMException) throw new Error("This browser couldn’t save your personal macros. Check available storage.");
          throw error;
        }
        setVersion((value) => value + 1);
        onAccepted?.();
        return;
      }
      if (!seat?.canManage || (!payload && !source)) throw new Error("This macro cannot be changed.");
      const attemptScope = "dice-macro:save";
      const attempt = options.beginAppendMutation(attemptScope, { campaignId, userId, source, payload });
      await options.runWorkspaceBoundAction(async (request) => {
        const config = { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey };
        const path = source ? "/api/v1/dice-macros/" + encodeURIComponent(source.id)
          : "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dice-macros";
        if (!source) await apiPost<DiceMacro>(path, payload, config);
        else if (payload) await apiPatch<DiceMacro>(path, { ...payload, expectedUpdatedAt: source.updatedAt }, config);
        else await apiDelete<DiceMacro>(path + "?expectedUpdatedAt=" + encodeURIComponent(source.updatedAt), config);
        options.completeAppendMutation(attemptScope, attempt);
      }, async () => {
        if (committed.current.identity !== identity || getSessionTransportEpoch() !== epoch) return;
        onAccepted?.();
        await options.refresh().catch(() => options.setStatus("Macro saved. Reconnect to refresh the library."));
      });
    });
  }

  async function inviteTable(entry: MacroEntry, prompt: string) {
    const current = findMacro(entries, entry);
    if (!seat?.canInvite || !publicCampaignMacro(current) || current.updatedAt !== entry.updatedAt) {
      throw new Error("Reopen the current public macro before inviting the table.");
    }
    const scope = "dice-macro:invite";
    const payload = {
      campaignId, expectedUserId: userId, body: prompt, visibility: "public" as const,
      macroInvite: { macroId: current.id, expectedMacroUpdatedAt: current.updatedAt },
    };
    await submit(async () => {
      const attempt = options.beginAppendMutation(scope, payload);
      await options.runWorkspaceBoundAction(async ({ controller }) => {
        await apiPost<ChatMessage>("/api/v1/chat/messages", payload, { signal: controller.signal, idempotencyKey: attempt.idempotencyKey });
        options.completeAppendMutation(scope, attempt);
      }, async () => {
        await options.refresh().catch(() => options.setStatus("Invitation posted. Reconnect to refresh chat."));
      });
    });
  }

  async function sendRoll(data: MacroRoll) {
    if (data.campaignId !== campaignId) throw new Error("Reopen this macro in the current campaign.");
    await submit(async () => {
      const scope = "dice-roll:macro";
      const attempt = options.beginAppendMutation(scope, { userId, data });
      await options.runWorkspaceBoundAction(async (request) => {
        const roll = await options.outbox.post({ kind: "roll", data }, {
          idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal,
        });
        options.completeAppendMutation(scope, attempt);
        return roll && "total" in roll ? roll : undefined;
      }, async (roll) => {
        if (!roll) return options.setStatus("Roll queued for reconnection");
        options.setRollStatusAfterDiceReveal(roll, "Rolled " + roll.total);
        await options.refresh().catch(() => options.setStatus("Roll recorded. Reconnect to refresh the table."));
      });
    });
  }

  function show(screen: MacroScreen, onRolled?: () => void) {
    assertCurrent();
    setLaunch({ identity, screen, onRolled });
  }

  function review(entry: MacroEntry, privateOnly = false) {
    show({ kind: "review", source: macroReference(entry), visibility: macroVisibility(entry, privateOnly ? "gm_only" : diceVisibility),
      privateOnly: privateOnly || privateMacro(entry) });
  }

  function invitation(messageId: string) {
    return snapshot.chat.find((message) => message.id === messageId && message.campaignId === campaignId);
  }

  async function run(entry: MacroEntry, privateOnly = false) {
    assertCurrent();
    const latest = entry.scope === "device" ? currentPersonalMacro(key, entry) : findMacro(entries, entry);
    if (!latest || latest.updatedAt !== entry.updatedAt) throw new Error("This macro changed. Reopen it before rolling.");
    const plan = parseDiceMacro(latest.formula);
    if (plan.fields.length || plan.prompts.length) return review(latest, privateOnly);
    await sendRoll(prepareMacroRoll(campaignId, latest, macroVisibility(latest, privateOnly ? "gm_only" : diceVisibility)));
  }

  const events: MacroControls & { identity: string } = {
    identity, entries, run, review,
    reviewInvitation(messageId) {
      const entry = seat?.canRespond && invitedMacro(campaignId, invitation(messageId), entries);
      if (!entry) return options.setStatus("This invitation is no longer available.");
      show({ kind: "review", source: macroReference(entry), visibility: macroVisibility(entry, diceVisibility), inviteMessageId: messageId });
    },
    open: () => show({ kind: "library" }),
    create: () => show({
      kind: "edit", scope: "device", draft: {
        name: "", formula: diceFormula.trim(), visibility: /^\/gmroll\s/i.test(diceFormula.trim()) || diceVisibility !== "public" ? "gm_only" : "public",
      },
    }),
    reviewFormula(formula, requested, onRolled) {
      const visibility = requested === "public" && !/^\/gmroll\s/i.test(formula.trim()) ? "public" : "gm_only";
      show({ kind: "review", source: { scope: "inline", formula, visibility }, visibility }, onRolled);
    },
  };
  const committed = useRef(events);
  useLayoutEffect(() => { committed.current = events; });
  // Keep the chat rail memoized while other parts of the application change.
  const controls = useMemo<MacroControls | undefined>(() => identity ? {
    entries,
    open: () => committed.current.open(),
    create: () => committed.current.create(),
    run: (...args) => committed.current.run(...args),
    review: (...args) => committed.current.review(...args),
    reviewInvitation: seat?.canRespond ? (messageId) => committed.current.reviewInvitation?.(messageId) : undefined,
    reviewFormula: (...args) => committed.current.reviewFormula(...args),
  } : undefined, [identity, entries, seat?.canRespond]);

  return {
    controls,
    command(query: string) {
      if (!controls) throw new Error("Macros are unavailable for this seat.");
      const name = query.toLowerCase();
      const matches = entries.filter((entry) => entry.name.toLowerCase() === name);
      if (matches.length === 1) controls.review(matches[0]!);
      else show({ kind: "library", query });
    },
    palette: () => controls ? macroPalette(entries) : [],
    async runPalette(id: string) {
      if (!controls) throw new Error("Macros are unavailable for this seat.");
      if (id === "macros") return controls.open();
      const entry = entries.find((item) => "macro:" + macroKey(item) === id);
      if (!entry) throw new Error("This macro is no longer available.");
      await controls.run(entry);
    },
    panel: launch?.identity === identity && seat ? <DeferredPanel label="dice macros">
      <LazyDiceMacroPanel key={identity} start={launch.screen} campaignId={campaignId} actors={seat.actors}
        draftKey={tableDraftKey("macro", seat.member)}
        onInvite={seat.canInvite ? inviteTable : undefined}
        invitation={launch.screen.kind === "review" && launch.screen.inviteMessageId ? invitation(launch.screen.inviteMessageId) : undefined}
        hotbarPrefix={hotbarStoragePrefix(baseUrl, userId, campaignId)}
        selectedActorId={options.selectedActorId} entries={entries} canManage={seat.canManage}
        diceFormula={diceFormula} diceVisibility={diceVisibility} busy={pending === identity}
        recovery={library?.blocked ? "blocked" : library?.damaged !== undefined ? {
          raw: library.damaged,
          repair: (reviewed) => {
            assertCurrent();
            repairPersonalLibrary(key, reviewed);
            setVersion((value) => value + 1);
          },
        } : undefined}
        onRestore={(reviewed, additions) => {
          assertCurrent();
          addPersonalMacros(key, reviewed, additions);
          setVersion((value) => value + 1);
        }}
        onSave={saveCurrentDiceFormula} onClose={() => setLaunch(undefined)}
        onRoll={async (data, source) => {
          if (source?.scope === "device") currentPersonalMacro(key, source);
          await sendRoll(data);
          assertCurrent();
          if (launch.screen.kind === "review" && launch.screen.source.scope === "inline"
            && launch.screen.source.formula === data.macro.template) launch.onRolled?.();
          setLaunch(undefined);
        }}
      />
    </DeferredPanel> : null,
  };
}
