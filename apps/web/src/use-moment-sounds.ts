import { useEffect } from "react";
import type { SoundLayer } from "./interface-sounds.js";
import type { TableSignals } from "./table-signals.js";

/** The sounds load beside the open table, so they're ready before the first swing. */
export function useMomentSounds(table: TableSignals, sceneId: string | undefined, play: (layers: readonly SoundLayer[]) => void) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let left = false;
    void import("./moment-sounds.js").then(({ momentSound }) => {
      if (!left) stop = table.subscribeMoments(({ moment }) => { if (moment.sceneId === sceneId) play(momentSound(moment)); });
    }, () => undefined);
    return () => { left = true; stop?.(); };
  }, [table, sceneId, play]);
}
