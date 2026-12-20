import type { SystemManifestIdentity } from "@open-tabletop/core";
import { Check, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { SystemRuntimeInfo } from "./api.js";
import { DeclarativeSystemControls, type SystemManagementContext } from "./declarative-system-controls.js";
import { sheetIdentity } from "./sheet-builder-files.js";
import type { SheetCheck } from "./sheet-builder-model.js";

export interface BuilderAccess {
  context: SystemManagementContext;
  systems: SystemRuntimeInfo[];
  canManage: boolean;
  canCreate: boolean;
}

type Review = Extract<SheetCheck, { ok: true }>;

export function versionState(systems: SystemRuntimeInfo[], identity: SystemManifestIdentity) {
  const system = systems.find((item) => item.id === identity.systemId);
  const taken = system?.source === "bundled" || !!system && system.definition?.kind !== "declarative-v1";
  const version = system?.installedVersions?.find((item) => item.systemId === identity.systemId && item.version === identity.version);
  const registered = !!version && version.checksum === identity.checksum;
  const bound = registered && system?.binding?.systemId === identity.systemId &&
    system.binding.version === identity.version && system.binding.checksum === identity.checksum;
  return { system, taken, collision: !!version && !registered, registered, bound, active: bound && system?.active === true };
}

function nextVersion(identity: SystemManifestIdentity, versions: SystemManifestIdentity[]) {
  const [major, minor, patch] = identity.version.split(".");
  let index = BigInt(patch!) + 1n;
  const used = new Set(versions.map((item) => item.version));
  const prefix = major + "." + minor + ".";
  while (used.has(prefix + index)) index++;
  return prefix + index;
}

interface SetupProps extends BuilderAccess {
  review: Review;
  changeVersion(version: string): void;
  onPending(value: boolean): void;
}

export function SheetSetup({ review, systems, context, canManage, canCreate, changeVersion, onPending }: SetupProps) {
  const [verification, setVerification] = useState<{ json: string; identity?: SystemManifestIdentity }>();
  const { json, manifest } = review;
  useEffect(() => {
    let current = true;
    void sheetIdentity(manifest).then(
      (identity) => { if (current) setVerification({ json, identity }); },
      () => { if (current) setVerification({ json }); },
    );
    return () => { current = false; };
  }, [json, manifest]);

  if (verification?.json !== json) return <p role="status">Checking the exact version…</p>;
  const { identity } = verification;
  if (!identity) return <p role="alert">Open this file in a secure browser context to verify it before registration.</p>;
  const { system, taken, collision, registered, bound, active } = versionState(systems, identity);
  const title = !registered ? "Register this version" : !bound ? "Bind to this campaign" : !active ? "Choose the default system" : "Create a character";
  const progress = [{ label: "Register", done: registered }, { label: "Bind", done: bound }, { label: "Activate", done: active }];
  const { fields } = manifest.definition.sheet;
  const rolls = manifest.definition.quickRolls;
  const next = nextVersion(identity, system?.installedVersions ?? []);
  return <div className="sb-stack">
    <div className="sb-title"><h3>{title}</h3></div>
    <ol className="sb-progress" aria-label="Setup progress">
      {progress.map(({ label, done }, index) => <li key={label} data-done={done || undefined}>
        {done ? <Check size={15} aria-label="Complete" /> : <span>{index + 1}</span>}{label}
      </li>)}
    </ol>
    <div className="sb-paper sb-review">
      <strong><ShieldCheck size={17} aria-hidden="true" />{manifest.name} · {manifest.version}</strong>
      <small>{manifest.id} · {fields.length} fields · {rolls.length} quick rolls · {rolls.filter((roll) => roll.cost).length} with costs</small>
      <details>
        <summary>Package details</summary>
        <p>Runs under existing permissions. The package contains field definitions, defaults and dice rules.</p>
        <p>{manifest.permissions.join(" · ")}</p>
        <code>{identity.checksum}</code>
      </details>
    </div>
    {taken ? <p role="alert">This ID belongs to another kind of system. Choose a new ID in System.</p>
      : collision ? <>
        <p role="alert">This version is already registered with different rules. Use a fresh version or change the system ID.</p>
        <button type="button" className="ghost-button" onClick={() => changeVersion(next)}>Use version {next}</button>
      </> : !registered && !context.canRegisterSystem
        ? <p>Download this draft for a server administrator who can manage the campaign. Only that role can register a new version.</p>
        : <>
          <p role="status">{!registered
            ? "Registration saves a fixed version on the server. Anyone with access to the catalog may see the defaults. Binding and activation are separate steps."
            : !bound ? "The server has this exact version. Bind it to use its sheets here. The campaign default stays unchanged."
            : !active ? "This version is bound. Activate to make it the default for new characters, or create just one character below."
            : "This version is the campaign default. Existing characters keep their own systems."}</p>
          <DeclarativeSystemControls context={context} system={registered ? system : undefined} canManage={canManage} canCreate={canCreate}
            reviewed={{ identity, json, onPending }} />
        </>}
  </div>;
}
