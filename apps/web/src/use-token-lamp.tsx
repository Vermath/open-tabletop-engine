import type { Actor, PermissionName, Scene, Token, TokenLamp, TokenLampControl } from "@open-tabletop/core";
import { lazy, useEffect, useState } from "react";
import { apiPatch } from "./api.js";
import { DeferredPanel, deferredPanelImporters } from "./deferred-panels.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { lampAccess, type TokenLampProps } from "./token-lamp-access.js";
import type { RefreshWorkspace, WorkspaceRequests } from "./use-workspace-requests.js";

const LampDialog = lazy(deferredPanelImporters.lamp);

interface Options {
  scene?: Scene;
  userId: string;
  tokens: Token[];
  actors: Actor[];
  requests: WorkspaceRequests;
  refresh: RefreshWorkspace;
  hasPermission(permission: PermissionName): boolean;
  currentSceneId(): string;
  disabled: boolean;
  setQuietStatus(message: string): void;
}

export function useTokenLamp({ scene, userId, tokens, actors, requests, refresh, hasPermission, currentSceneId, disabled, setQuietStatus }: Options) {
  const scope = JSON.stringify([scene?.campaignId, scene?.id, userId, disabled]);
  const [editing, setEditing] = useState<{ scope: string; token: Token }>();
  useEffect(() => { setEditing(undefined); }, [scope]);
  const manager = hasPermission("scene.update") && hasPermission("token.update");
  const enabled = !disabled && scene && (manager || (hasPermission("token.read") && hasPermission("token.move")));
  const props: TokenLampProps = enabled ? {
    canEditLamp: manager,
    onOpenLamp: (token) => setEditing({ scope, token }),
    onSwitchLamp: (token) => save(token, { lampControl: { lit: !token.lamp?.lit } }),
  } : {};
  const current = editing?.scope === scope ? tokens.find((row) => row.id === editing.token.id && row.sceneId === scene?.id) : undefined;
  const access = lampAccess(props, current, userId, actors);

  async function save(token: Token, command: { lamp: TokenLamp | null } | { lampControl: TokenLampControl }) {
    if (!scene || token.sceneId !== scene.id || !lampAccess(props, token, userId, actors)) return;
    const payload = { expectedUpdatedAt: token.updatedAt, ...command };
    const idempotencyKey = sharedMutationIdempotencyKey("token:lamp:" + token.id, token.updatedAt, payload);
    await requests.runWorkspaceBoundAction(
      (request) => apiPatch<Token>("/api/v1/tokens/" + encodeURIComponent(token.id), payload, { idempotencyKey, signal: request.controller.signal }),
      async (changed) => {
        if (currentSceneId() !== scene.id) return;
        setEditing(undefined);
        setQuietStatus(changed.name + (changed.lamp ? (changed.lamp.lit ? " · Light on" : " · Light off") : " · Light removed"));
        await refresh(scene.campaignId, scene.id, { syncStatus: false });
      },
    );
  }

  function apply(token: Token, lamp: TokenLamp | null) {
    if (access === "owner" && lamp) {
      return save(token, { lampControl: { lit: lamp.lit, ...(lamp.angle < 360 ? { facing: lamp.facing } : {}) } });
    }
    return save(token, { lamp });
  }

  return {
    props,
    dialog: access && scene && current && editing?.scope === scope && <DeferredPanel label="carried light">
      <LampDialog key={editing.token.id + editing.token.updatedAt + access}
        scene={scene} token={editing.token} manager={access === "editor"} stale={editing.token.updatedAt !== current.updatedAt}
        onReload={() => setEditing({ scope, token: current })}
        onSave={(lamp) => apply(editing.token, lamp)} onClose={() => setEditing(undefined)} />
    </DeferredPanel>,
  };
}
