import { MAX_MOVEMENT_GROUP, MAX_MOVEMENT_STOPS, maxMovementBudget,
  type MovementGroupMode, type Scene, type Token, type VisionPoint, type VisionSnapshot } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import type { PartyControl } from "./movement-party.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

export interface DraftInputs {
  budgetText: string;
  dash: boolean;
  avoid: boolean;
  mode: MovementGroupMode;
  via: VisionPoint[];
  selected?: VisionPoint;
}

/** Persist only the choices made by the author. Sight, computed routes,
 * action approvals and opponent data must be obtained afresh on recovery. */
interface MovementDraft extends DraftInputs {
  sceneRevision: string;
  combat: boolean;
  members: { id: string; revision: string }[];
}

type DraftScope = Pick<PartyControl, "eligible" | "order"> & {
  scene: Scene; userId: string; combatActive?: boolean; vision?: VisionSnapshot; deviceSeat?: CampaignMemberInfo;
};

export function movementDraftKey(scope: DraftScope) {
  const { userId, scene, order, vision, deviceSeat } = scope;
  if (!order[0] || deviceSeat?.campaignId !== scene.campaignId || deviceSeat.userId !== userId ||
      !deviceSeat.permissions.includes("token.move") || (vision && (vision.userId !== userId || vision.sceneId !== scene.id))) return;
  return localDraftKeyForSeat("movement", deviceSeat, vision ? "player" : "manager", scene.id, scene.createdAt, order[0]);
}

export function privatePlan(scene: Scene, members: Token[], combat: boolean, inputs: DraftInputs): MovementDraft {
  const point = ({ x, y }: VisionPoint) => ({ x, y });
  // Changing the destination should reuse the existing range, which is
  // memoized by waypoint identity. Strip unrelated fields before saving.
  const via = inputs.via.every((value) => Object.keys(value).every((key) => key === "x" || key === "y"))
    ? inputs.via : inputs.via.map(point);
  return {
    sceneRevision: scene.updatedAt, combat,
    members: members.map(({ id, updatedAt }) => ({ id, revision: updatedAt })),
    mode: inputs.mode, budgetText: inputs.budgetText, dash: inputs.dash, avoid: inputs.avoid,
    via, ...(inputs.selected && { selected: point(inputs.selected) }),
  };
}

function point(value: unknown): value is VisionPoint {
  if (!value || typeof value !== "object") return false;
  const { x, y } = value as Partial<VisionPoint>;
  return Number.isFinite(x) && Number.isFinite(y);
}

export function validPrivatePlan(value: unknown): value is MovementDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { budgetText, dash, avoid, mode, selected, via, members, sceneRevision, combat } = value as Partial<MovementDraft>;
  return typeof sceneRevision === "string" && typeof combat === "boolean" && typeof dash === "boolean" &&
    typeof avoid === "boolean" && typeof budgetText === "string" && budgetText.length <= 32 &&
    (mode === "formation" || mode === "single-file") && (selected === undefined || point(selected)) &&
    Array.isArray(via) && via.length <= MAX_MOVEMENT_STOPS && via.every(point) &&
    Array.isArray(members) && members.length > 0 && members.length <= MAX_MOVEMENT_GROUP &&
    members.every((entry) => entry && typeof entry.id === "string" && typeof entry.revision === "string") &&
    new Set(members.map((entry) => entry.id)).size === members.length;
}

export function canResumePlan(draft: MovementDraft, { scene, eligible, order, combatActive }: DraftScope): boolean {
  const budget = Number(draft.budgetText);
  const inside = ({ x, y }: VisionPoint) => x >= 0 && x <= scene.width && y >= 0 && y <= scene.height;
  // Opening with the leader alone can recover a group. A deliberate new
  // multi-selection must never silently change its membership or order.
  return draft.sceneRevision === scene.updatedAt && draft.combat === Boolean(combatActive) &&
    budget >= .01 && budget <= maxMovementBudget(scene) && draft.members[0]!.id === order[0] &&
    (order.length === 1 || (order.length === draft.members.length && order.every((id, i) => draft.members[i]!.id === id))) &&
    draft.members.every(({ id, revision }) => eligible.some((piece) => piece.id === id && piece.sceneId === scene.id && !piece.locked && piece.updatedAt === revision)) &&
    draft.via.every(inside) && (!draft.selected || inside(draft.selected));
}

export function useMovementDraft(scope: DraftScope & PartyControl, members: Token[], setMode: (mode: MovementGroupMode) => void) {
  const [draft, write, device] = useDeviceDraft<MovementDraft | undefined>(movementDraftKey(scope), undefined, validPrivatePlan);
  const removal = useDraftDiscard(device, draft, undefined);
  // A failed removal must not activate an unreviewed route.
  const resume = device.restored && draft && canResumePlan(draft, scope) ? () => {
    scope.setOrder(draft.members.map(({ id }) => id));
    setMode(draft.mode);
    write(privatePlan(scope.scene, draft.members.map(({ id }) => scope.eligible.find((token) => token.id === id)!), draft.combat, draft));
  } : undefined;
  const discard = () => !draft || removal.discard();
  return {
    active: device.restored ? undefined : draft,
    save: (inputs: DraftInputs) => write(privatePlan(scope.scene, members, Boolean(scope.combatActive), inputs)),
    discard,
    committed() { if (draft) device.reset(undefined); },
    setOrder(ids: string[]) { if (discard()) scope.setOrder(ids); },
    warning: removal.notice ?? ((device.status === "failed" || device.status === "conflict") && <DeviceDraftNotice status={device.status} />),
    notice(focus: () => void) {
      if (draft && resume) return <div className="movement-actions" role="group" aria-label="Private movement draft">
        <span>Draft on this device · {draft.members.length === 1 ? "1 piece" : draft.members.length + " pieces"}</span>
        <button type="button" className="ghost-button small" onClick={() => { resume(); focus(); }}>Resume plan</button>
        <button type="button" className="ghost-button small" onClick={() => { if (discard()) focus(); }}>Discard draft</button>
      </div>;
      return null;
    },
  };
}
