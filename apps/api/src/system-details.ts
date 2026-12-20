import type { Campaign, EngineState, SystemInstallation, SystemManifestIdentity } from "@open-tabletop/core";
import { type SystemManifest, declarativeSystemCapabilities } from "@open-tabletop/system-sdk";
import { isBundledSystem, registeredSystems, systemRuntimeCapabilities } from "./registries.js";
import { resolvePinnedDeclarativeSystem } from "./declarative-system-state.js";
import { installedDeclarativeIdentity } from "./declarative-system-host.js";
import type { StateStore } from "./store.js";
import { groupBy } from "./collection-counts.js";

function describeSystem(installations: SystemInstallation[], system: SystemManifest, active = false, binding?: SystemManifestIdentity) {
  const installation = installations.find((entry) => entry.manifest.version === system.version);
  const runtimeCapabilities =
    system.definition?.kind === "declarative-v1" ? declarativeSystemCapabilities(structuredClone(system)) : systemRuntimeCapabilities(system.id);
  const installedVersions = installations.filter((entry) => entry.manifest.definition?.kind === "declarative-v1").map(installedDeclarativeIdentity);
  const bundled = isBundledSystem(system.id);
  return {
    ...system,
    active,
    source: bundled ? ("bundled" as const) : ("api" as const),
    dataDriven: !bundled,
    runtimeCapabilities,
    unsupportedCapabilities: system.capabilities.filter((capability) => !runtimeCapabilities.includes(capability)),
    installedAt: installation?.createdAt,
    ...(installedVersions.length ? { installedVersions } : {}),
    ...(binding ? { binding } : {}),
  };
}

export function systemRuntimeInfo(store: { state: Pick<EngineState, "systemInstallations"> }, system: SystemManifest) {
  return describeSystem(
    store.state.systemInstallations.filter((entry) => entry.manifest.id === system.id),
    system,
  );
}

export function campaignSystemInfo(
  store: StateStore,
  campaign: Campaign,
  system: SystemManifest,
  installations = store.state.systemInstallations.filter((entry) => entry.manifest.id === system.id),
) {
  const binding = campaign.systemBindings?.find((entry) => entry.systemId === system.id);
  const selected = binding ? resolvePinnedDeclarativeSystem(store.state, campaign.id, system.id).manifest : system;
  return describeSystem(installations, selected, campaign.defaultSystemId === system.id, binding);
}

/** The campaign list and snapshot must select the same pinned manifest. */
export function registeredSystemDetails(store: StateStore, campaign?: Campaign) {
  const installed = groupBy(store.state.systemInstallations, (entry) => entry.manifest.id);
  return registeredSystems(store.state).map((system) => {
    const installations = installed.get(system.id) ?? [];
    return campaign ? campaignSystemInfo(store, campaign, system, installations) : describeSystem(installations, system);
  });
}
