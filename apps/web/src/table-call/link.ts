import type { CallAvailability, CallCommand, CallEnvelope, CallEvent } from "@open-tabletop/core";

type Listener = () => void;
type Receive = (event?: CallEvent) => void;
type Send = (command: CallCommand) => boolean;

interface LinkState {
  available?: CallAvailability;
  open: boolean;
  reveal?: number;
}

/** Tied to a campaign socket, independent of a view or selected scene. */
export function tableCallLink(campaignId: string) {
  const listeners = new Set<Listener>();
  const receivers = new Set<Receive>();
  let view: LinkState = { open: false };
  let transport: Send | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function publish(next: LinkState) {
    view = next;
    for (const notify of listeners) notify();
  }

  function close() {
    clearTimeout(expiry);
    if (view.open || view.available) {
      // A failed send during teardown can report a second disconnect immediately.
      publish({ open: false });
      for (const receive of receivers) receive();
    }
  }
  function open() { if (view.available) publish({ ...view, open: true, reveal: (view.reveal ?? 0) + 1 }); }

  return {
    snapshot: () => view,
    subscribe(notify: Listener) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    listen(receive: Receive) {
      receivers.add(receive);
      return () => { receivers.delete(receive); };
    },
    open,
    dismiss() { if (view.open) publish({ ...view, open: false }); },
    send(command: CallCommand) { return transport?.(command) ?? false; },
    connect(send: Send) { transport = send; },
    disconnect() {
      transport = undefined;
      close();
    },
    receive(message: unknown) {
      if (!message || typeof message !== "object" || (message as Partial<CallEnvelope>).channel !== "table.call") return false;
      const { campaignId: target, event } = message as CallEnvelope;
      if (transport && target === campaignId && event && typeof event === "object") {
        if (event.type === "available") {
          // Only a fresh, authenticated heartbeat can keep media live.
          clearTimeout(expiry);
          expiry = setTimeout(close, 50_000);
          publish({ ...view, available: event });
        }
        if (event.type === "issue" && event.reason === "denied") close();
        else for (const receive of receivers) receive(event);
      }
      return true;
    },
  };
}

export type TableCallLink = ReturnType<typeof tableCallLink>;
