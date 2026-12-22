import { createContext, useContext, useEffect, useState } from "react";

/** Only open an existing control. In particular, the target is never the
 * button that sends a message, rolls dice, downloads a file or starts sharing. */
export type PaletteTarget = "my-notes" | "device-storage" | "text-size" | "table-display" | "party-rolls" | "hotbar"
  | "weather" | "photo-map" | "trace-map" | "cards" | "tables" | "odds" | "dice-record"
  | "sheet-actions" | "sheet-export" | "auras" | "combat-review";

interface Launch {
  scope: string;
  target: PaletteTarget;
  claim(): boolean;
  cancel(): void;
}

export const PaletteLaunch = createContext<Launch | undefined>(undefined);

/** The journal and other panels are lazy. Deliver a request once when its
 * normal launcher mounts. New input, a seat change or a failed load cancels it. */
export function usePaletteLaunch(scope: string) {
  const [pending, setPending] = useState<Launch>();
  const current = pending?.scope === scope ? pending : undefined;
  useEffect(() => {
    if (!pending) return;
    const cancel = pending.cancel;
    if (pending !== current) return cancel();
    const timeout = window.setTimeout(cancel, 8000);
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("keydown", cancel, true);
    return () => {
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("keydown", cancel, true);
      window.clearTimeout(timeout);
    };
  }, [pending, current]);

  function request(target: PaletteTarget) {
    let active = true;
    const next: Launch = {
      scope, target,
      cancel() {
        active = false;
        setPending((value) => value === next ? undefined : value);
      },
      claim() {
        if (!active) return false;
        next.cancel();
        return true;
      }
    };
    setPending(next);
  }
  return { current, request };
}

export function usePaletteTarget(target: PaletteTarget, available: boolean, open: () => void) {
  const pending = useContext(PaletteLaunch);
  useEffect(() => {
    if (pending?.target === target && available && pending.claim()) open();
  }, [pending, target, available, open]);
}
