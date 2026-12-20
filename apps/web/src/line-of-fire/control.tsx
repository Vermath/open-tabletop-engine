import { isMapVideoMimeType, type MapAsset, type Scene, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { ScanEye } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import type { CampaignMemberInfo } from "../api.js";

const FireDialog = lazy(() => import("./dialog.js"));

export function fireReviewer(member: CampaignMemberInfo | undefined, viewerId: string | undefined, scene?: Scene, asset?: MapAsset) {
  if (!member?.active || !scene || member.userId !== viewerId || member.campaignId !== scene.campaignId ||
    !["owner", "gm", "assistant_gm"].includes(member.role) ||
    !member.permissions.includes("scene.update") || !member.permissions.includes("token.reveal")) return;
  const map = asset && asset.campaignId === scene.campaignId && asset.id === scene.backgroundAssetId &&
    !isMapVideoMimeType(asset.mimeType) ? asset : undefined;
  return { userId: member.userId, sceneId: scene.id, map };
}

export type Reviewer = NonNullable<ReturnType<typeof fireReviewer>>;
export type FireRequest = {
  kind: "pair";
  source: string;
  target: string;
  choose?(source: string, target: string): void;
} | {
  kind: "template";
  area: SceneAnnotation;
  omitted: string[];
  spare(ids: string[]): void;
};

export interface FireOptions {
  reviewer: Reviewer;
  scene: Scene;
  tokens: Token[];
  request: FireRequest;
}

export function FireControl({ disabled, ...props }: FireOptions & { disabled: boolean }) {
  const [launcher, set] = useState<HTMLButtonElement>();
  const { reviewer, scene, request } = props;
  const available = scene.id === reviewer.sceneId && !disabled;
  useEffect(() => { if (!available) set(undefined); }, [available]);
  if (scene.id !== reviewer.sceneId) return null;
  return <>
    <button type="button" className="ghost-button small" disabled={disabled} aria-haspopup="dialog"
      onClick={(event) => set(event.currentTarget)}>
      <ScanEye size={15} aria-hidden="true" />{request.kind === "pair" ? "Line of fire" : "Check cover"}
    </button>
    {launcher && available && <Suspense fallback={<span role="status">Checking lines…</span>}>
      <FireDialog {...props} launcher={launcher} close={() => set(undefined)} />
    </Suspense>}
  </>;
}
