import { useLayoutEffect, useRef, useState, type RefCallback } from "react";

export const exitCleanupMs = 140;

export function interfaceMotionReduced(): boolean {
  return typeof window === "undefined" || document.documentElement.dataset.reducedMotion === "true" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Keep the painted surface briefly while its controls and focus trap are already inactive. */
export function useInterfacePresence(open: boolean) {
  const [keepMounted, setKeepMounted] = useState(open);
  useLayoutEffect(() => {
    if (open) {
      setKeepMounted(true);
      return;
    }
    if (!keepMounted) return;
    if (interfaceMotionReduced()) {
      setKeepMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setKeepMounted(false), exitCleanupMs);
    return () => window.clearTimeout(timer);
  }, [open, keepMounted]);
  return { mounted: open || keepMounted, closing: !open };
}

/** Complete an exit when its actual fade finishes, is cancelled (e.g. by
 * reduced motion), or is absent. A detached ref cannot update its stack. */
function watchExit(complete: () => void): RefCallback<HTMLElement> {
  return (node) => {
    if (!node) return;
    let attached = true;
    const fade = node.getAnimations().find((animation) => animation instanceof CSSAnimation && animation.animationName === "interface-exit");
    const finish = () => { if (attached) complete(); };
    void Promise.resolve(fade?.finished).then(finish, finish);
    return () => { attached = false; };
  };
}

interface InterfaceItem<T> {
  item: T;
  exitRef?: RefCallback<HTMLElement>;
}

export function useInterfaceItems<T extends { id: number }>(items: readonly T[]): readonly InterfaceItem<T>[] {
  const previous = useRef(items);
  const [leaving, setLeaving] = useState<InterfaceItem<T>[]>([]);
  useLayoutEffect(() => {
    const removed = previous.current.filter(({ id }) => !items.some((item) => item.id === id));
    previous.current = items;
    if (removed.length === 0 || interfaceMotionReduced()) return;
    // Keep the same ref while siblings render or resize. A fixed cleanup
    // timer can fire independently of the render that mounted this exit.
    const exits = removed.map((item) => ({
      item,
      exitRef: watchExit(() => setLeaving((current) => current.filter((entry) => entry.item.id !== item.id))),
    }));
    setLeaving((current) => [...current, ...exits]);
  }, [items]);
  return [...items.map((item) => ({ item })), ...leaving];
}
