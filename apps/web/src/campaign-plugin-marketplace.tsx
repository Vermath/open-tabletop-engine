import { PackageCheck, Plus, RefreshCw, RotateCcw, Shield, WandSparkles, X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { PluginRuntimeInfo } from "./api.js";
import type { SystemManagementContext } from "./declarative-system-controls.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, formatDateTime, formatNumber } from "./sheet-format.js";

const LazyManager = lazy(() => import("./campaign-plugin-manager.js").then(({ CampaignPluginManager }) => ({ default: CampaignPluginManager })));

interface PluginInstallReview {
  plugin: PluginRuntimeInfo;
  campaignUpdatedAt?: string;
  version: string;
  requestedPermissions: string[];
  actionLabel: string;
  trust: PluginRuntimeInfo["trust"];
  source?: PluginRuntimeInfo["source"];
}

type PluginVersionReview = NonNullable<PluginRuntimeInfo["versionCompatibility"]>[number];

export function pluginVersionReview(plugin: PluginRuntimeInfo, version: string): PluginVersionReview | undefined {
  return plugin.versionCompatibility?.find((candidate) => candidate.version === version);
}

export function initialPluginInstallPermissions(plugin: PluginRuntimeInfo, requested = plugin.permissionReview?.requestedPermissions ?? plugin.permissions): string[] {
  if (!plugin.installed) return [...requested];
  return requested.filter((permission) => plugin.grantedPermissions.includes(permission));
}

export function pluginInstallActionLabel(plugin: PluginRuntimeInfo, version = plugin.distribution.latestVersion): string {
  if (!plugin.installed) return `Install ${version}`;
  if (version === plugin.distribution.latestVersion) return `Upgrade to ${version}`;
  return `Roll back to ${version}`;
}

function warnings(plugin: PluginRuntimeInfo) {
  return [
    !plugin.trust.installable ? "trust blocked" : undefined,
    plugin.marketplaceReview?.installable === false ? "review blocked" : undefined,
    plugin.compatibleCore?.satisfied === false ? "core blocked" : undefined,
    !plugin.trust.signature?.verified ? "signature warning" : undefined,
    ...plugin.trust.errors,
  ].filter(Boolean);
}

export function canInstallVersion(plugin: PluginRuntimeInfo, version: string) {
  const target = pluginVersionReview(plugin, version);
  if (!target && version !== plugin.version) return false;
  const info = target ?? plugin;
  return info.trust.installable && info.marketplaceReview?.installable !== false &&
    !info.compatibilityBlock && info.compatibleCore?.satisfied !== false;
}

export interface CampaignPluginMarketplaceProps {
  systemManagement?: SystemManagementContext;
  plugins: PluginRuntimeInfo[];
  canInstall: boolean;
  canSyncRegistries?: boolean;
  onSyncPluginRegistries(): void;
  onInstallPlugin(plugin: PluginRuntimeInfo, version: string, permissions: string[]): void | Promise<void>;
  onRunCommand(plugin: PluginRuntimeInfo, command: string): void;
}

export function CampaignPluginMarketplace(props: CampaignPluginMarketplaceProps) {
  const [manage, setManage] = useState(false);
  const [pluginSearch, setPluginSearch] = useState("");
  const [pluginSourceFilter, setPluginSourceFilter] = useState<"all" | "local" | "registry">("all");
  const [pluginStatusFilter, setPluginStatusFilter] = useState<"all" | "installed" | "available" | "upgrade">("all");
  const [pluginCoreFilter, setPluginCoreFilter] = useState<"all" | "compatible" | "incompatible">("all");
  const [installReview, setInstallReview] = useState<PluginInstallReview>();
  const [selectedInstallPermissions, setSelectedInstallPermissions] = useState<string[]>([]);
  const [installBusy, setInstallBusy] = useState(false);
  const [installError, setInstallError] = useState("");
  const changed = installReview && (installReview.campaignUpdatedAt !== props.systemManagement?.campaign.updatedAt ||
    !props.canInstall || !props.plugins.some((plugin) => plugin.id === installReview.plugin.id &&
      canInstallVersion(plugin, installReview.version) && JSON.stringify(pluginVersionReview(plugin, installReview.version)?.source ?? plugin.source) === JSON.stringify(installReview.source)));
  const closeInstallReview = () => {
    if (installBusy) return;
    setInstallReview(undefined);
    setInstallError("");
  };
  const installReviewDialogRef = useModalAccessibility<HTMLDivElement>(closeInstallReview, { enabled: Boolean(installReview) });
  const registryPlugins = props.plugins.filter((plugin) => plugin.source?.type === "registry");
  const installedPlugins = props.plugins.filter((plugin) => plugin.installed);
  const incompatiblePlugins = props.plugins.filter((plugin) => plugin.compatibleCore?.satisfied === false);
  const trustBlockedPlugins = props.plugins.filter((plugin) => !plugin.trust.installable);
  const reviewBlockedPlugins = props.plugins.filter((plugin) => plugin.marketplaceReview?.installable === false);
  const signatureWarningPlugins = props.plugins.filter((plugin) => !plugin.trust.signature?.verified);
  const flagged = props.plugins.filter((plugin) => warnings(plugin).length);
  const registryHistory = registryPlugins.length > 0
    ? [{
        sourceKey: "registry-catalog",
        sourceLabel: "Registry catalog",
        packageCount: registryPlugins.length,
        installedCount: registryPlugins.filter((plugin) => plugin.installed).length,
        warningCount: flagged.filter((plugin) => plugin.source?.type === "registry").length,
        latestSyncedAt: registryPlugins.map((plugin) => plugin.source?.syncedAt).filter((syncedAt): syncedAt is string => Boolean(syncedAt)).sort((left, right) => Date.parse(right) - Date.parse(left))[0]
      }]
    : [];
  const commandCount = props.plugins.reduce((total, plugin) => total + (plugin.chatCommands?.length ?? 0), 0);
  const normalizedPluginSearch = pluginSearch.trim().toLocaleLowerCase();
  const filteredPlugins = props.plugins.filter((plugin) => {
    const sourceType = plugin.source?.type === "registry" ? "registry" : "local";
    if (pluginSourceFilter !== "all" && sourceType !== pluginSourceFilter) return false;
    if (pluginStatusFilter === "installed" && !plugin.installed) return false;
    if (pluginStatusFilter === "available" && plugin.installed) return false;
    if (pluginStatusFilter === "upgrade" && !plugin.updateAvailable) return false;
    if (pluginCoreFilter === "compatible" && plugin.compatibleCore?.satisfied === false) return false;
    if (pluginCoreFilter === "incompatible" && plugin.compatibleCore?.satisfied !== false) return false;
    if (!normalizedPluginSearch) return true;
    return [
      plugin.name,
      plugin.id,
      plugin.version,
      plugin.source?.packageId ?? "",
      plugin.compatibleCore?.range ?? "",
      plugin.compatibleCore?.coreVersion ?? "",
      plugin.compatibleCore?.satisfied === false ? "incompatible core blocked" : "compatible core",
      plugin.marketplaceReview?.review.status ?? "",
      ...plugin.permissions
    ].some((value) => value.toLocaleLowerCase().includes(normalizedPluginSearch));
  });

  function beginInstallReview(plugin: PluginRuntimeInfo, requestedVersion = plugin.distribution.latestVersion) {
    const target = pluginVersionReview(plugin, requestedVersion);
    const requestedPermissions = [...(target?.permissionReview.requestedPermissions ?? target?.permissions ?? plugin.permissionReview?.requestedPermissions ?? plugin.permissions)];
    setInstallReview({
      plugin,
      campaignUpdatedAt: props.systemManagement?.campaign.updatedAt,
      version: requestedVersion,
      requestedPermissions,
      actionLabel: plugin.installedVersion === requestedVersion ? "Reinstall " + requestedVersion : pluginInstallActionLabel(plugin, requestedVersion),
      trust: target?.trust ?? plugin.trust,
      source: target?.source ?? plugin.source
    });
    setSelectedInstallPermissions(initialPluginInstallPermissions(plugin, requestedPermissions));
    setInstallError("");
  }

  function toggleInstallPermission(permission: string) {
    setSelectedInstallPermissions((current) => current.includes(permission)
      ? current.filter((candidate) => candidate !== permission)
      : [...current, permission]);
  }

  async function confirmPluginInstall() {
    if (!installReview || installBusy || changed) return;
    setInstallBusy(true);
    setInstallError("");
    try {
      await props.onInstallPlugin(installReview.plugin, installReview.version, selectedInstallPermissions);
      setInstallReview(undefined);
      setSelectedInstallPermissions([]);
    } catch (installFailure) {
      setInstallError(errorMessage(installFailure));
    } finally {
      setInstallBusy(false);
    }
  }

  return (
    <>
      <div className="metric-row">
        <span>Plugin Marketplace</span>
        <strong>{formatNumber(props.plugins.length)} packages</strong>
      </div>
      {props.canInstall && props.systemManagement && <>
        <button className="ghost-button wide" type="button" aria-haspopup="dialog" onClick={() => setManage(true)}>
          <PackageCheck size={16} aria-hidden="true" />Manage installations
        </button>
        {manage && <Suspense fallback={<p role="status">Opening installations…</p>}>
          <LazyManager context={props.systemManagement} close={() => setManage(false)} />
        </Suspense>}
      </>}
      <div className="metric-row">
        <span>Registry Browser</span>
        <strong>{formatNumber(registryPlugins.length)} registry packages</strong>
      </div>
      <div className="admin-meta">
        <span>{formatNumber(installedPlugins.length)} installed</span>
        <span>{formatNumber(commandCount)} commands</span>
        <span>{formatNumber(props.plugins.filter((plugin) => plugin.updateAvailable).length)} upgrades</span>
        <span>{formatNumber(incompatiblePlugins.length)} incompatible</span>
      </div>
      <button className="ghost-button wide" type="button" onClick={props.onSyncPluginRegistries} disabled={!props.canSyncRegistries}>
        <RefreshCw size={16} /> Sync marketplace registries
      </button>
      <details className="create-drawer diagnostics-drawer" aria-label="Plugin marketplace risk review">
        <summary><Shield size={15} /> Marketplace risk review <strong>{formatNumber(flagged.length)} flagged</strong></summary>
        <p className="panel-status-line">
          <span>{formatNumber(trustBlockedPlugins.length)} trust blocked</span>
          <span>{formatNumber(reviewBlockedPlugins.length)} review blocked</span>
          <span>{formatNumber(incompatiblePlugins.length)} core blocked</span>
          <span>{formatNumber(signatureWarningPlugins.length)} signature warnings</span>
        </p>
        {flagged.length === 0 ? (
          <div className="empty-state compact">No marketplace trust, review, core, or signature warnings in the current catalog.</div>
        ) : (
          <div className="asset-pressure-list">
            {flagged.slice(0, 4).map((plugin) => (
              <div className="operator-row tool-call-row" key={`marketplace-risk-${plugin.id}`}>
                <span>{plugin.name}</span>
                <strong>{warnings(plugin).join(", ")}</strong>
              </div>
            ))}
          </div>
        )}
      </details>
      <details className="create-drawer diagnostics-drawer" aria-label="Plugin registry history">
        <summary><RefreshCw size={15} /> Registry history <strong>{formatNumber(registryHistory.length)} sources</strong></summary>
        <p className="panel-status-line">
          <span>{formatNumber(registryPlugins.length)} registry packages</span>
          <span>{formatNumber(registryPlugins.filter((plugin) => plugin.installed).length)} installed</span>
          <span>{formatNumber(registryHistory.reduce((total, registry) => total + registry.warningCount, 0))} warnings</span>
        </p>
        {registryHistory.length === 0 ? (
          <div className="empty-state compact">No registry package history is present in the current catalog; last sync is unknown.</div>
        ) : (
          <div className="asset-pressure-list">
            {registryHistory.map((registry) => (
              <div className="operator-row tool-call-row" key={`marketplace-registry-${registry.sourceKey}`}>
                <span>{registry.sourceLabel}</span>
                <strong>{formatNumber(registry.packageCount)} packages - {formatNumber(registry.installedCount)} installed - {formatNumber(registry.warningCount)} warnings - last sync {registry.latestSyncedAt ? formatDateTime(registry.latestSyncedAt) : "unknown"}</strong>
              </div>
            ))}
          </div>
        )}
      </details>
      <section className="operator-section content-import-form" aria-label="Plugin marketplace filters">
        <div className="admin-form-grid">
          <label>
            <span>Search</span>
            <input aria-label="Plugin marketplace search" value={pluginSearch} placeholder="Plugin, package, permission" onChange={(event) => setPluginSearch(event.target.value)} />
          </label>
          <label>
            <span>Source</span>
            <select aria-label="Plugin marketplace source filter" value={pluginSourceFilter} onChange={(event) => setPluginSourceFilter(event.target.value as typeof pluginSourceFilter)}>
              <option value="all">All sources</option>
              <option value="local">Local packages</option>
              <option value="registry">Registry packages</option>
            </select>
          </label>
          <label>
            <span>Status</span>
            <select aria-label="Plugin marketplace status filter" value={pluginStatusFilter} onChange={(event) => setPluginStatusFilter(event.target.value as typeof pluginStatusFilter)}>
              <option value="all">All packages</option>
              <option value="installed">Installed</option>
              <option value="available">Available</option>
              <option value="upgrade">Upgrade ready</option>
            </select>
          </label>
          <label>
            <span>Core</span>
            <select aria-label="Plugin marketplace core filter" value={pluginCoreFilter} onChange={(event) => setPluginCoreFilter(event.target.value as typeof pluginCoreFilter)}>
              <option value="all">All core ranges</option>
              <option value="compatible">Compatible core</option>
              <option value="incompatible">Incompatible core</option>
            </select>
          </label>
        </div>
        <p className="panel-subtitle">{formatNumber(filteredPlugins.length)} of {formatNumber(props.plugins.length)} packages shown</p>
      </section>
      {filteredPlugins.map((plugin) => {
        const compatibilityBlock = plugin.compatibilityBlock ?? (plugin.compatibleCore?.satisfied === false ? `Plugin requires core ${plugin.compatibleCore.range}; server core is ${plugin.compatibleCore.coreVersion}` : undefined);
        const pluginCommandBlock = !plugin.installedVersion || !canInstallVersion(plugin, plugin.installedVersion) || !plugin.grantedPermissions.includes("chat.write");
        const versionCompatibility = plugin.versionCompatibility ?? [];
        const compatibleVersionCount = versionCompatibility.length > 0 ? versionCompatibility.filter((version) => version.compatibleCore.satisfied).length : plugin.distribution.availableVersions.length;
        const blockedVersionCount = versionCompatibility.filter((version) => !version.compatibleCore.satisfied).length;
        const editable = (version: string) => props.canInstall && canInstallVersion(plugin, version);
        const installedVersion = plugin.installedVersion;
        const rollbacks = plugin.rollbackVersions.filter((version) => version !== plugin.distribution.latestVersion);
        return (
          <article className="proposal" key={plugin.id}>
            <span>{plugin.installed ? "installed plugin" : "available plugin"}</span>
            <h3>{plugin.name}</h3>
            <div className="admin-meta">
              <span>Trust: {plugin.trust.status}</span>
              <span>Policy: {plugin.trust.policy}</span>
              <span>Review: {plugin.marketplaceReview?.review.status ?? "not required"}</span>
            </div>
            <p>Permission review: {(plugin.permissionReview?.requestedPermissions ?? plugin.permissions).join(", ") || "none requested"}</p>
            <details className="create-drawer diagnostics-drawer">
              <summary>Package and compatibility</summary>
              <div className="admin-meta">
                <span>Source: {plugin.source?.type ?? "local"}</span>
                <span>Package: {plugin.source?.packageId ?? plugin.id}</span>
                <span>Synced: {plugin.source?.syncedAt ? formatDateTime(plugin.source.syncedAt) : "bundled"}</span>
              </div>
              <div className="admin-meta">
                <span>Signature: {plugin.trust.signature ? `${plugin.trust.signature.verified ? "verified" : "unverified"}${plugin.trust.signature.keyId ? ` ${plugin.trust.signature.keyId}` : ""}` : "not signed"}</span>
                <span>Checksum: {plugin.source?.checksum?.slice(0, 12) ?? plugin.source?.manifestChecksum?.slice(0, 12) ?? "unavailable"}</span>
                <span>Sandbox: {plugin.source?.sandbox ?? "manifest"}</span>
              </div>
              <div className="admin-meta">
                <span>{formatNumber(plugin.grantedPermissions.length)} granted</span>
                <span>{formatNumber(plugin.missingPermissions.length)} missing</span>
                <span>{plugin.permissionReview?.grantRequired ? "grant required" : "grant current"}</span>
              </div>
              <p>Audit history: {formatNumber(plugin.audit?.installCount ?? 0)} plugin.install rows{plugin.audit?.lastInstallAt ? `; latest ${formatDateTime(plugin.audit.lastInstallAt)}` : ""}{plugin.audit?.versions.length ? `; versions ${plugin.audit.versions.join(", ")}` : ""}</p>
              <p>Compatibility: latest {plugin.distribution.latestVersion}; {plugin.updateAvailable ? "upgrade available" : "current version"}; rollback {plugin.rollbackVersions.length > 0 ? plugin.rollbackVersions.join(", ") : "none"}</p>
              <div className="admin-meta">
                <span>Core: {plugin.compatibleCore?.range ?? "unspecified"} on {plugin.compatibleCore?.coreVersion ?? "current"}</span>
                <span className={`status-pill ${plugin.compatibleCore?.satisfied === false ? "failed" : "completed"}`}>{plugin.compatibleCore?.satisfied === false ? "core incompatible" : "core compatible"}</span>
                <span>Versions: {formatNumber(compatibleVersionCount)} compatible, {formatNumber(blockedVersionCount)} blocked</span>
              </div>
            </details>
            {compatibilityBlock && <p>{compatibilityBlock}</p>}
            {plugin.trust.errors.length > 0 && <p>{plugin.trust.errors.join(", ")}</p>}
            {!plugin.installed ? (
              <div className="admin-actions">
                <button className="ghost-button" onClick={() => beginInstallReview(plugin)} disabled={!editable(plugin.distribution.latestVersion)}>
                  <Plus size={15} /> Review and install
                </button>
                {plugin.distribution.availableVersions.filter((version) => version !== plugin.distribution.latestVersion).map((version) => (
                  <button className="ghost-button" type="button" key={`${plugin.id}-install-${version}`} onClick={() => beginInstallReview(plugin, version)} disabled={!editable(version)}>
                    <Plus size={15} /> Install {version}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="admin-meta">
                  <span>Installed v{plugin.installedVersion ?? plugin.version}</span>
                  <span>{plugin.updateAvailable ? "upgrade ready" : "no upgrade"}</span>
                  {rollbacks.length > 0 && <span>rollback ready</span>}
                </div>
                <div className="admin-actions">
                  {props.canInstall && installedVersion && <button type="button" className="ghost-button"
                    onClick={() => beginInstallReview(plugin, installedVersion)} disabled={!editable(installedVersion)}>
                    <Shield size={15} aria-hidden="true" /> Review permissions
                  </button>}
                  {plugin.updateAvailable && <button className="ghost-button" type="button" onClick={() => beginInstallReview(plugin)} disabled={!editable(plugin.distribution.latestVersion)}>
                    <RefreshCw size={15} /> Upgrade to {plugin.distribution.latestVersion}
                  </button>}
                  {rollbacks.map((version) => (
                    <button className="ghost-button" type="button" key={`${plugin.id}-rollback-${version}`} onClick={() => beginInstallReview(plugin, version)} disabled={!editable(version)}>
                      <RotateCcw size={15} /> Roll back to {version}
                    </button>
                  ))}
                </div>
                {pluginCommandBlock && Boolean(plugin.chatCommands?.length) && <p>Commands require an available package and the chat.write grant.</p>}
                {plugin.chatCommands?.map((command) => (
                  <button className="ghost-button" key={command.command} onClick={() => props.onRunCommand(plugin, command.command)} disabled={pluginCommandBlock}>
                    <WandSparkles size={15} /> {command.command}
                  </button>
                ))}
              </>
            )}
          </article>
        );
      })}
      {installReview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeInstallReview();
        }}>
          <div ref={installReviewDialogRef} className="modal-dialog plugin-permission-dialog" role="dialog" aria-modal="true" aria-labelledby="plugin-install-review-title" aria-describedby="plugin-install-review-description" tabIndex={-1}>
            <header className="creator-header">
              <div>
                <div className="section-title">Permission review</div>
                <h2 id="plugin-install-review-title">{installReview.actionLabel}</h2>
              </div>
              <button className="icon-button" type="button" aria-label="Close permission review" onClick={closeInstallReview} disabled={installBusy}>
                <X size={18} />
              </button>
            </header>
            <p id="plugin-install-review-description">
              Choose the capabilities {installReview.plugin.name} can use in this campaign. Unchecked permissions stay blocked.
            </p>
            <div className="admin-meta">
              <span>Trust: {installReview.trust.status}</span>
              <span>Source: {installReview.source?.packageId ?? "local package"}</span>
              <span>Version: {installReview.version}</span>
            </div>
            <div className="plugin-permission-review-list" role="group" aria-label="Permissions to grant">
              {installReview.requestedPermissions.length === 0 ? (
                <div className="empty-state compact">This plugin does not request campaign permissions.</div>
              ) : installReview.requestedPermissions.map((permission) => (
                <label className="plugin-permission-review-row" key={permission}>
                  <input type="checkbox" checked={selectedInstallPermissions.includes(permission)} disabled={installBusy} onChange={() => toggleInstallPermission(permission)} />
                  <span>
                    <strong>{permission}</strong>
                    <small>{installReview.plugin.grantedPermissions.includes(permission) ? "Currently granted" : "Requested by this version"}</small>
                  </span>
                </label>
              ))}
            </div>
            <p className="panel-subtitle">Grant only what the plugin needs. Missing permissions cause the corresponding command or event handler to fail closed.</p>
            {installReview.plugin.installed && <p className="panel-subtitle">This replaces the current grant. Pending commands will need a fresh review.</p>}
            {changed && <p role="alert" className="lore-load-state error">The campaign or package changed. Close and reopen the review before continuing.</p>}
            {installError && <div className="lore-load-state error" role="alert">{installError}</div>}
            <div className="button-row">
              <button className="ghost-button" type="button" onClick={closeInstallReview} disabled={installBusy}>Cancel</button>
              <button className="primary-button" type="button" onClick={() => void confirmPluginInstall()} disabled={installBusy || changed}>
                <Shield size={15} /> {installBusy ? "Applying..." : `${installReview.actionLabel} with ${selectedInstallPermissions.length} permission${selectedInstallPermissions.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
