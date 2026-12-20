import { useEffect, useLayoutEffect, useRef } from "react";

type ResolveControl = () => HTMLElement | null | undefined;

/** Inline decisions replace their own trigger. Wait until the replacement
 * control is mounted and enabled, then keep it inside its scroll region. */
export function useFocusAfterRender() {
  const pending = useRef<ResolveControl | null>(null);
  useLayoutEffect(() => {
    const target = pending.current?.();
    pending.current = null;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  return (resolve: ResolveControl) => { pending.current = resolve; };
}

/** Focus once when a control becomes usable, unless the user has moved on.
 * A floating panel can finish loading after another menu already has focus. */
export function useInitialControlFocus<T extends HTMLElement>(enabled: boolean) {
  const control = useRef<T>(null);
  const pending = useRef(true);
  // Let a closing dialog restore its opener before listening for a new choice.
  useEffect(() => {
    if (!pending.current) return;
    const listeners = new AbortController();
    const finish = () => {
      pending.current = false;
      listeners.abort();
    };
    const options = { capture: true, signal: listeners.signal };
    document.addEventListener("focusin", finish, options);
    document.addEventListener("pointerdown", finish, options);
    const frame = enabled ? window.requestAnimationFrame(() => {
      if (!pending.current) return;
      finish();
      control.current?.focus();
    }) : undefined;
    return () => {
      listeners.abort();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [enabled]);
  return control;
}
