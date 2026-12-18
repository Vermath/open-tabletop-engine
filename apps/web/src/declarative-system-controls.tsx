import type { Actor, Campaign, SystemManifestIdentity } from "@open-tabletop/core";
import { Upload, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiPost, type CampaignMemberInfo, type SystemRuntimeInfo } from "./api.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { errorMessage } from "./sheet-format.js";
import { prepareDeclarativeCharacter, prepareSystemActivation, prepareSystemBinding, prepareSystemManifestInstall } from "./system-actions.js";

export interface SystemManagementContext {
  campaign: Pick<Campaign, "id" | "updatedAt">;
  currentUserId: string;
  members?: CampaignMemberInfo[];
  seat?: CampaignMemberInfo;
  canRegisterSystem: boolean;
  onChanged(actor?: Actor): Promise<void>;
  onOpenActorSheet(actor: Actor): void;
}

interface DeclarativeControlsProps {
  context: SystemManagementContext;
  system?: SystemRuntimeInfo;
  canManage: boolean;
  canCreate: boolean;
  /** The visual editor always targets one complete, reviewed package. */
  reviewed?: { identity: SystemManifestIdentity; json: string; onPending?(busy: boolean): void };
}

export function DeclarativeSystemControls(props: DeclarativeControlsProps) {
  const { context, system } = props;
  const scope = JSON.stringify([context.campaign.id, context.currentUserId, system?.id, props.reviewed?.identity.checksum]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const mounted = useRef(true);
  const controllers = useRef(new Set<AbortController>());
  const action = useRetryableAction(scope);
  const [manifestJson, setManifestJson] = useState("");
  const [versionKey, setVersionKey] = useState("");
  const [name, setName] = useState("");
  const [assigned, setAssigned] = useState("");
  const owners = props.canManage && props.canCreate ? (context.members ?? []).filter((member) =>
    member.campaignId === context.campaign.id && member.active && member.userId === member.user.id &&
    member.userId !== context.currentUserId && ["owner", "gm", "assistant_gm", "player"].includes(member.role) &&
    member.permissions.includes("actor.read") && (member.permissions.includes("actor.updateOwned") || member.permissions.includes("actor.update"))) : [];
  const ownerAvailable = !assigned || owners.some((member) => member.userId === assigned);
  const [status, setStatus] = useState("");
  useEffect(() => {
    mounted.current = true;
    setManifestJson(""); setVersionKey(""); setName(""); setAssigned(""); setStatus("");
    return () => { mounted.current = false; for (const controller of controllers.current) controller.abort(); controllers.current.clear(); };
  }, [scope]);
  const busy = action.operation?.kind === "pending";
  const report = props.reviewed?.onPending;
  useEffect(() => {
    report?.(busy);
    return () => report?.(false);
  }, [busy, report]);
  const versions = (system?.installedVersions ?? []).filter((version) => version.systemId === system?.id);
  const identityKey = (identity: SystemManifestIdentity) => `${identity.version}:${identity.checksum}`;
  const selectedVersion = props.reviewed
    ? versions.find((version) => identityKey(version) === identityKey(props.reviewed!.identity) && version.systemId === props.reviewed!.identity.systemId)
    : versions.find((version) => identityKey(version) === versionKey) ?? versions.find((version) => system?.binding && identityKey(version) === identityKey(system.binding)) ?? versions[0];
  const alreadyBound = Boolean(selectedVersion && system?.binding && selectedVersion.systemId === system.binding.systemId &&
    identityKey(selectedVersion) === identityKey(system.binding));
  const showBinding = !props.reviewed || !alreadyBound;

  function run(label: string, prepare: () => { path: string; payload: unknown; idempotencyKey: string }, createsActor = false) {
    let request: ReturnType<typeof prepare> | undefined;
    void action.runAction(label, async () => {
      if (!mounted.current || scopeRef.current !== scope) return;
      request ??= prepare();
      const controller = new AbortController();
      controllers.current.add(controller);
      const isCurrent = () => mounted.current && scopeRef.current === scope && !controller.signal.aborted;
      try {
        const result = await apiPost<Actor>(request.path, request.payload, { signal: controller.signal, idempotencyKey: request.idempotencyKey });
        if (!isCurrent()) return;
        await context.onChanged(createsActor ? result : undefined);
        if (!isCurrent()) return;
        setStatus(`${label} completed.`);
        if (createsActor) { setName(""); setAssigned(""); context.onOpenActorSheet(result); }
      } catch (error) {
        if (!isCurrent()) return;
        const issues = error instanceof ApiError && error.body && typeof error.body === "object" && "issues" in error.body && Array.isArray(error.body.issues) ? error.body.issues : [];
        const diagnostics = issues.map((issue: unknown) => issue && typeof issue === "object" && "message" in issue && typeof issue.message === "string" ? issue.message : "").filter(Boolean);
        if (diagnostics.length) throw new Error(`${errorMessage(error)} ${diagnostics.join(" ")}`);
        throw error;
      } finally { controllers.current.delete(controller); }
    });
  }

  return <section className="operator-section" aria-label={system ? `${system.name} rules management` : "Install rules manifest"}>
    <RetryableActionNotice operation={action.operation} onRetry={action.retryAction ? () => void action.retryAction?.() : undefined} onDismiss={action.clearAction} />
    {!system ? context.canRegisterSystem && (props.reviewed ? <button type="button" className="primary-button wide" disabled={busy}
      onClick={() => {
        const attemptId = globalThis.crypto.randomUUID();
        const json = props.reviewed!.json;
        run("Register version", () => prepareSystemManifestInstall(context.campaign.id, json, attemptId));
      }}>Register version</button> : <details className="create-drawer">
      <summary><Upload size={15} /> Install rules manifest</summary>
      <p>Paste a JSON rules definition with character fields, defaults, and quick rolls. The server checks the supported limits and validates it before installation.</p>
      <form onSubmit={(event) => { event.preventDefault(); const attemptId = globalThis.crypto.randomUUID(); run("Install rules manifest", () => prepareSystemManifestInstall(context.campaign.id, manifestJson, attemptId)); }}>
        <label><span>Rules manifest JSON</span><textarea aria-label="Rules manifest JSON" rows={10} value={manifestJson} disabled={busy} onChange={(event) => setManifestJson(event.currentTarget.value)} /></label>
        <button className="ghost-button" type="submit" disabled={busy || !manifestJson.trim()}>Install manifest</button>
      </form>
    </details>) : <>
      <div className="metric-row"><span>Campaign rules version</span><strong title={system.binding?.checksum}>{system.binding ? `${system.binding.version} · ${system.binding.checksum.slice(0, 12)}` : "Not bound"}</strong></div>
      {!props.reviewed && <label className="sheet-row"><span>Installed version</span><select aria-label={`${system.name} installed version`} value={selectedVersion ? identityKey(selectedVersion) : ""} disabled={busy || !props.canManage} onChange={(event) => setVersionKey(event.currentTarget.value)}>
        {versions.length === 0 && <option value="">No installed versions</option>}
        {versions.map((version) => <option key={identityKey(version)} value={identityKey(version)} title={version.checksum}>{version.version} · {version.checksum.slice(0, 12)}</option>)}
      </select></label>}
      {showBinding && <p>{!props.reviewed && "Choose the exact version for this campaign. "}Existing characters and items must pass its rules before the version can change.</p>}
      {(showBinding || !system.active) && <div className="button-row">
        {showBinding && <button className="ghost-button" type="button" disabled={busy || !props.canManage || !selectedVersion || alreadyBound}
          onClick={() => { if (selectedVersion) run(system.binding ? "Change rules version" : "Bind rules version", () => prepareSystemBinding(context.campaign, system, selectedVersion)); }}>
          {system.binding ? "Change rules version" : "Bind rules version"}
        </button>}
        {!system.active && <button className="ghost-button" type="button" disabled={busy || !props.canManage || !alreadyBound} onClick={() => run("Activate rules system", () => prepareSystemActivation(context.campaign, system))}>Activate</button>}
      </div>}
      {props.canCreate && <form onSubmit={(event) => {
        event.preventDefault();
        if (!alreadyBound || !ownerAvailable || !name.trim() || busy) return;
        const attemptId = globalThis.crypto.randomUUID();
        run("Create character", () => prepareDeclarativeCharacter(context.campaign, system, name, assigned || context.currentUserId, attemptId), true);
      }}>
        <label className="sheet-row"><span>Character name</span><input aria-label={`${system.name} character name`} value={name} disabled={busy || !alreadyBound} onChange={(event) => setName(event.currentTarget.value)} /></label>
        {(owners.length > 0 || assigned) && <label className="sheet-row"><span>Sheet owner</span>
          <select aria-label="Sheet owner" value={assigned} disabled={busy || !alreadyBound} onChange={(event) => setAssigned(event.target.value)}>
            <option value="">Me</option>
            {!ownerAvailable && <option value={assigned} disabled>Seat no longer available</option>}
            {owners.map((member) => <option key={member.id} value={member.userId}>{member.user.displayName}</option>)}
          </select>
        </label>}
        {!ownerAvailable && <p role="alert">Select a current campaign member.</p>}
        <button className="ghost-button" type="submit" disabled={busy || !alreadyBound || !name.trim() || !ownerAvailable}><UserPlus size={15} /> Create character</button>
      </form>}
    </>}
    {status && <p className="admin-status" role="status">{status}</p>}
    {(!props.reviewed || system || status || action.operation?.kind === "error") &&
      <button className="ghost-button small" type="button" disabled={busy} onClick={() => void action.runAction("Refresh rules catalog", async () => { if (!mounted.current || scopeRef.current !== scope) return; try { await context.onChanged(); } catch (error) { if (mounted.current && scopeRef.current === scope) throw error; } })}>Refresh rules catalog</button>}
  </section>;
}
