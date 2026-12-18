import type { Token } from "@open-tabletop/core";
import { Crosshair } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStableHandlers } from "./board-render-stability.js";

type TargetToken = Pick<Token, "id" | "actorId" | "sceneId" | "layer" | "hidden">;

// An action targets an actor. A map token is just another way to choose one
// of the sheet's existing options, never a change to the party's map marks.
export function actionMapTargets(sceneId: string, tokens: readonly TargetToken[], actors: ReadonlyMap<string, unknown>) {
  const ids = new Map<string, string>();
  for (const token of tokens) {
    if (token.sceneId === sceneId && !token.hidden && (token.layer ?? "player") === "player" &&
        token.actorId && actors.has(token.actorId)) ids.set(token.id, token.actorId);
  }
  return ids;
}

export interface ActionMapPick {
  label: string;
  targets: ReadonlyMap<string, string>;
  finish(tokenId?: string): void;
}

export function ActionMapTarget({ sceneId, tokens, actors, label, select, publish }: {
  sceneId: string; tokens: readonly TargetToken[]; actors: ReadonlyMap<string, unknown>; label: string;
  select(actorId: string): void; publish(pick?: ActionMapPick): void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useState(false);
  const targets = useMemo(() => actionMapTargets(sceneId, tokens, actors), [sceneId, tokens, actors]);
  const { finish } = useStableHandlers({
    finish(tokenId?: string) {
      const actor = tokenId && targets.get(tokenId);
      if (actor) select(actor);
      setArmed(false);
      // A full-screen sheet is temporarily hidden while the player picks.
      requestAnimationFrame(() => button.current?.focus());
    }
  });

  // This control lives only as long as the selected sheet, roll and permissions.
  useLayoutEffect(() => {
    if (!armed) return;
    if (!targets.size) { setArmed(false); return; }
    publish({ label, targets, finish });
    return () => publish(undefined);
  }, [armed, targets, label, publish, finish]);

  return targets.size ? <button type="button" ref={button} className="ghost-button" aria-pressed={armed}
    onClick={() => setArmed(!armed)}><Crosshair size={15} /> Pick on map</button> : null;
}
