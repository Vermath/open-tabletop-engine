import type { Actor, Token } from "@open-tabletop/core";

export interface TokenLampProps {
  canEditLamp?: boolean;
  onOpenLamp?(token: Token): void;
  onSwitchLamp?(token: Token): Promise<void>;
}

/** Keep private, undelegated and locked lamps out of player menus. */
export function lampAccess(
  props: Pick<TokenLampProps, "canEditLamp" | "onOpenLamp">, token: Token | undefined, userId: string,
  actors: readonly Pick<Actor, "id" | "ownerUserId">[],
): "editor" | "owner" | undefined {
  if (!token || !props.onOpenLamp) return;
  if (props.canEditLamp) return "editor";
  if (!token.lamp?.ownerControl || token.locked || token.hidden || (token.layer ?? "player") !== "player") return;
  if (token.ownerUserIds?.includes(userId) || (token.actorId && actors.some((actor) =>
    actor.id === token.actorId && actor.ownerUserId === userId))) return "owner";
}
