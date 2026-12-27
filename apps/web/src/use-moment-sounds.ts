import { castFitsScene, type Scene } from "@open-tabletop/core";
import { useEffect } from "react";
import type { SoundLayer } from "./interface-sounds.js";
import type { TableSignals } from "./table-signals.js";

/** The sounds load beside the open table, so they're ready before the first swing. */
export function useMomentSounds(table: TableSignals, scene: Scene | undefined, play: (layers: readonly SoundLayer[]) => void) {
  const { id, width, height } = scene ?? {};
  useEffect(() => {
    if (!id || !width || !height) return;
    let stop: (() => void) | undefined;
    let left = false;
    void import("./moment-sounds.js").then(({ castSound, momentSound }) => {
      if (left) return;
      const offMoment = table.subscribeMoments(({ moment }) => { if (moment.sceneId === id) play(momentSound(moment)); });
      const offCast = table.subscribe((event) => {
        const spell = event?.signal;
        if (spell?.kind === "effect" && castFitsScene(spell, { id, width, height })) play(castSound(spell));
      });
      stop = () => { offMoment(); offCast(); };
    }, () => undefined);
    return () => { left = true; stop?.(); };
  }, [table, id, width, height, play]);
}
