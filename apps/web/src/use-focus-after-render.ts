import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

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

/** Watch from the moment a panel opens, including the wait for its code. */
export function useInitialFocusRequest() {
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
    return () => listeners.abort();
  }, []);
  return pending;
}

/** Claim initial focus once the field is usable, unless the user moved on. */
export function useInitialControlFocus<T extends HTMLElement>(enabled: boolean, pending: RefObject<boolean>) {
  const control = useRef<T>(null);
  useEffect(() => {
    if (!enabled || !pending.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (!pending.current) return;
      pending.current = false;
      control.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [enabled, pending]);
  return control;
}
