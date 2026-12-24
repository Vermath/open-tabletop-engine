import { useEffect, useRef, useState } from "react";
import type { SoundLayer } from "./interface-sounds.js";
import type { Seen, TableCue, TableView } from "./table-cues.js";
import type { TableSignals } from "./table-signals.js";

type Kit = Pick<typeof import("./table-cues.js"), "lookAtTable" | "tableCues"> & Pick<typeof import("./cue-sounds.js"), "cueSound">;

/** An attack or a spell already showed the arrow leaving, the body dropping or the ally appearing. */
export function freshCues(cues: readonly TableCue[], played: ReturnType<TableSignals["justPlayed"]>) {
  if (!played) return cues;
  return cues.filter(({ kind }) => !(kind === "use" || kind === "power" || kind === "fall" || (played === "step" && kind === "steps") || (played === "arrive" && kind === "place")
    || (played === "rest" && kind === "recover")));
}

/** Give every change at the table a sound and a mark on the map. The kit loads after the table is up. */
export function useTableCues(view: TableView, table: TableSignals, play: (layers: readonly SoundLayer[]) => void) {
  const [kit, setKit] = useState<Kit>();
  const before = useRef<Seen | undefined>(undefined);
  useEffect(() => {
    let left = false;
    void Promise.all([import("./table-cues.js"), import("./cue-sounds.js")]).then(([{ lookAtTable, tableCues }, { cueSound }]) => {
      if (!left) setKit({ lookAtTable, tableCues, cueSound });
    }, () => undefined);
    return () => { left = true; };
  }, []);
  const { seat, viewerId, seesAll, seesVitals, scene, tokens, actors, items, combat, rolls, tumbling, handouts, doors } = view;
  useEffect(() => {
    if (!kit || !seat) { before.current = undefined; return; }
    const look = { seat, viewerId, seesAll, seesVitals, scene, tokens, actors, items, combat, rolls, tumbling, handouts, doors };
    const now = kit.lookAtTable(look);
    const cues = freshCues(kit.tableCues(before.current, now, look), table.justPlayed(scene?.id));
    before.current = now;
    if (!cues.length) return;
    table.showCues(cues);
    if (!table.state().muted) play(kit.cueSound(cues));
  }, [kit, table, play, seat, viewerId, seesAll, seesVitals, scene, tokens, actors, items, combat, rolls, tumbling, handouts, doors]);
}
