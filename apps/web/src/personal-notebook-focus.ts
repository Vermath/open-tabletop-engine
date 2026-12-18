import { useLayoutEffect, useRef } from "react";

type ResolveControl = () => HTMLElement | null | undefined;

/** Inline decisions replace their own trigger. Wait until the replacement
 * control is mounted and enabled, then keep it inside the notebook scroller. */
export function useNotebookFocus() {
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
