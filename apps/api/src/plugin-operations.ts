import { type AuditLog, nowIso, type PermissionGrant, type PermissionName, type PluginStorageEntry } from "@open-tabletop/core";
import { comparePluginVersions } from "@open-tabletop/plugin-sdk";
import type { FastifyReply } from "fastify";
import { runtimeNumberEnv, timestampAgeSeconds } from "./app-values.js";
import { isLocalhostRuntimeUrl, severityRank } from "./asset-operations.js";
import { countBy } from "./collection-counts.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import {
  CORE_COMPATIBILITY_VERSION, ensurePluginReview, pluginCoreCompatibilityBlock, pluginCoreCompatibilityInfo,
  pluginCoreRangeSatisfied, pluginGrantIdentityBlock, pluginReviewForDisplay, pluginReviewInstallBlock, pluginReviewPolicyMode,
  pluginTrustErrorMessage, pluginVersionFromGrant, publicPluginReviewInfo,
} from "./plugin-catalog.js";
import type { LoadedPlugin, PluginInventoryWarning, PluginRuntimeRegistry } from "./plugin-runtime.js";
import { PLUGIN_STORAGE_MAX_VALUE_BYTES, pluginStorageValueSize } from "./plugin-storage.js";
import { pluginRegistryRevision } from "./plugin-system-operator.js";
import { badRequest, forbidden } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { envNumber } from "./runtime-settings.js";
import type { StateStore } from "./store.js";

const PLUGIN_REGISTRY_STALE_SECONDS = 7 * 24 * 60 * 60;

const PLUGIN_STORAGE_NEAR_LIMIT_BYTES = 12 * 1024;

function pluginStoragePressureEntries(entries: PluginStorageEntry[]) {
  return entries
    .map((entry) => ({ id: entry.id, campaignId: entry.campaignId, pluginId: entry.pluginId, key: entry.key, sizeBytes: pluginStorageValueSize(entry.value), updatedByType: entry.updatedByType, updatedAt: entry.updatedAt }))
    .sort((left, right) => right.sizeBytes - left.sizeBytes || left.pluginId.localeCompare(right.pluginId) || left.key.localeCompare(right.key))
    .slice(0, 10);
}

export function adminPluginReviewSnapshot(store: StateStore, pluginRegistry: PluginRuntimeRegistry) {
  const plugins = pluginRegistry.listPackages();
  const reviewedPlugins = plugins.map((plugin) => publicPluginReviewInfo(plugin, ensurePluginReview(store, plugin)));
  const totals = { pending: reviewedPlugins.filter((item) => item.review.status === "pending").length, approved: reviewedPlugins.filter((item) => item.review.status === "approved").length, rejected: reviewedPlugins.filter((item) => item.review.status === "rejected").length, blocked: reviewedPlugins.filter((item) => !item.installable).length };
  return { generatedAt: nowIso(), registryRevision: pluginRegistryRevision(plugins), policy: { mode: pluginReviewPolicyMode() }, totals, plugins: reviewedPlugins.sort((left, right) => left.plugin.name.localeCompare(right.plugin.name) || right.plugin.version.localeCompare(left.plugin.version)) };
}

export function adminPluginOperations(store: StateStore, pluginRegistry: PluginRuntimeRegistry) {
  const packages = pluginRegistry.listPackages();
  const installed = store.state.permissionGrants.filter((grant) => grant.subjectType === "plugin").map((grant) => pluginOperationalInstall(store, pluginRegistry, grant));
  const storageEntries = store.state.pluginStorage;
  const reviewSnapshot = adminPluginReviewSnapshot(store, pluginRegistry);
  const commandAuditLogs = store.state.auditLogs.filter((log) => log.action === "plugin.chatCommand" || log.action === "plugin.chatCommand.proposed");
  const failedCommandAuditLogs = store.state.auditLogs.filter((log) => log.action === "plugin.chatCommand.failed");
  const storageAuditLogs = store.state.auditLogs.filter((log) => log.action === "plugin.storageSet" || log.action === "plugin.storageDelete" || log.action === "plugin.storageMutation");
  const installAuditLogs = store.state.auditLogs.filter((log) => log.action === "plugin.install");
  const compatibilityOperations = pluginCompatibilityOperationsSummary(packages, installed);
  const installOperations = pluginInstallOperationsSummary(installAuditLogs);
  const totals = { catalogPluginCount: pluginRegistry.list().length, packageCount: packages.length, loadErrorCount: pluginRegistry.errors.length, installedGrantCount: installed.length, healthyInstalledCount: installed.filter((item) => item.status === "healthy").length, blockedInstalledCount: installed.filter((item) => item.status === "blocked").length, missingInstalledCount: installed.filter((item) => item.status === "missing_package").length, permissionDriftCount: installed.filter((item) => item.missingManifestPermissions.length > 0).length, incompatiblePackageCount: compatibilityOperations.incompatiblePackageCount, incompatibleInstalledCount: compatibilityOperations.incompatibleInstalledCount, storageEntryCount: storageEntries.length, commandAuditCount: commandAuditLogs.length, installAuditCount: installAuditLogs.length };
  const reviewOperations = pluginReviewOperationsSummary(reviewSnapshot.plugins);
  const registryOperations = pluginRegistryOperationsSummary(store, packages);
  const securityPosture = pluginSecurityPostureSummary(packages);
  const commandOperations = pluginCommandOperationsSummary(commandAuditLogs, failedCommandAuditLogs);
  const storageOperations = pluginStorageOperationsSummary(storageAuditLogs);
  const inventoryOperations = pluginPackageInventoryOperationsSummary(pluginRegistry.inventoryWarnings);
  const actionReasons = pluginOperationsActionReasons(totals, reviewOperations, registryOperations, compatibilityOperations, securityPosture, commandOperations, inventoryOperations);
  const recentCommands = commandAuditLogs.slice(-10).reverse().map(pluginCommandAuditSummary);
  const permissionDrift = installed
    .filter((item) => item.missingManifestPermissions.length > 0)
    .map((item) => ({ campaignId: item.campaignId, pluginId: item.pluginId, name: "name" in item && item.name ? item.name : item.pluginId, installedVersion: item.installedVersion, missingPermissions: [...item.missingManifestPermissions], grantedPermissionCount: item.grantedPermissions.length, requestedPermissionCount: "requestedPermissions" in item && item.requestedPermissions ? item.requestedPermissions.length : item.grantedPermissions.length }))
    .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.campaignId.localeCompare(right.campaignId))
    .slice(0, 20);
  const storage = { entryCount: storageEntries.length, byPlugin: countBy(storageEntries, (entry) => entry.pluginId), byCampaign: countBy(storageEntries, (entry) => entry.campaignId), largestEntries: pluginStoragePressureEntries(storageEntries), nearLimitEntries: pluginStoragePressureEntries(storageEntries.filter((entry) => pluginStorageValueSize(entry.value) >= PLUGIN_STORAGE_NEAR_LIMIT_BYTES)), nearLimitBytes: PLUGIN_STORAGE_NEAR_LIMIT_BYTES, maxValueBytes: PLUGIN_STORAGE_MAX_VALUE_BYTES };
  return { generatedAt: nowIso(), registryRevision: reviewSnapshot.registryRevision, actionRequired: actionReasons.length > 0, actionReasons, policy: { review: pluginReviewPolicyMode(), trust: pluginRegistry.trustPolicy.policy }, totals, reviews: reviewSnapshot.totals, reviewOperations, securityPosture, registryOperations, compatibilityOperations, installOperations, remediationQueue: pluginOperationsRemediationQueue({ loadErrors: pluginRegistry.errors.map((error) => ({ packagePath: error.packagePath, errors: [...error.errors] })), installed, permissionDrift, reviewOperations, registryOperations, compatibilityOperations, securityPosture, commandOperations, inventoryOperations, storage }), permissionDrift, loadErrors: pluginRegistry.errors.map((error) => ({ packagePath: error.packagePath, errors: [...error.errors] })), installed, storage, storageOperations, commandOperations, inventoryOperations, recentCommands };
}

function pluginStorageOperationsSummary(storageAuditLogs: AuditLog[]) {
  const operations = storageAuditLogs.map(pluginStorageAuditSummary);
  const setMutationCount = operations.reduce((sum, operation) => sum + operation.setCount, 0);
  const deleteMutationCount = operations.reduce((sum, operation) => sum + operation.deleteCount, 0);
  return { operationCount: operations.length, directSetCount: operations.filter((operation) => operation.operation === "set").length, directDeleteCount: operations.filter((operation) => operation.operation === "delete").length, commandMutationCount: operations.filter((operation) => operation.operation === "command_mutation").length, setMutationCount, deleteMutationCount, deletedEntryCount: operations.reduce((sum, operation) => sum + (operation.deleted ? 1 : 0), 0) + operations.filter((operation) => operation.operation === "command_mutation").reduce((sum, operation) => sum + operation.deleteCount, 0), byPlugin: countBy(operations, (operation) => operation.pluginId ?? "unknown"), byCampaign: countBy(operations, (operation) => operation.campaignId ?? "unknown"), recentOperations: operations.slice(-10).reverse() };
}

function pluginStorageAuditSummary(log: AuditLog) {
  const after = isRecord(log.after) ? log.after : {};
  const setMutations = Array.isArray(after.set) ? after.set.length : log.action === "plugin.storageSet" ? 1 : 0;
  const deleteMutations = Array.isArray(after.deleted) ? after.deleted.length : log.action === "plugin.storageDelete" ? 1 : 0;
  const operation = log.action === "plugin.storageSet" ? "set" : log.action === "plugin.storageDelete" ? "delete" : "command_mutation";
  return { id: log.id, campaignId: log.campaignId, pluginId: typeof after.pluginId === "string" ? after.pluginId : log.targetId, actorType: log.actorType, actorUserId: log.actorUserId, operation, key: typeof after.key === "string" ? after.key : undefined, sizeBytes: typeof after.size === "number" ? after.size : undefined, deleted: typeof after.deleted === "boolean" ? after.deleted : undefined, setCount: setMutations, deleteCount: deleteMutations, createdAt: log.createdAt };
}

function pluginInstallOperationsSummary(installAuditLogs: AuditLog[]) {
  const previousByGrant = new Map<string, { version?: string; grantedPermissionCount: number }>();
  const chronological = [...installAuditLogs].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
  const operations = chronological.map((log) => {
    const after = isRecord(log.after) ? log.after : {};
    const pluginId = typeof after.pluginId === "string" ? after.pluginId : log.targetId;
    const grantKey = `${log.campaignId ?? "unknown"}:${pluginId ?? "unknown"}`;
    const version = typeof after.version === "string" ? after.version : undefined;
    const previous = previousByGrant.get(grantKey);
    const grantedPermissions = Array.isArray(after.grantedPermissions) ? after.grantedPermissions.filter((permission): permission is string => typeof permission === "string") : [];
    const requestedPermissions = Array.isArray(after.requestedPermissions) ? after.requestedPermissions.filter((permission): permission is string => typeof permission === "string") : [];
    const missingPermissions = Array.isArray(after.missingPermissions) ? after.missingPermissions.filter((permission): permission is string => typeof permission === "string") : [];
    const grantedPermissionCount = grantedPermissions.length;
    let versionComparison: number | undefined;
    if (previous?.version && version && previous.version !== version) {
      try {
        versionComparison = comparePluginVersions(version, previous.version);
      } catch {
        versionComparison = undefined;
      }
    }
    const operation = previous && previous.version && version && previous.version !== version && versionComparison !== undefined ? (versionComparison < 0 ? "rollback" : "upgrade") : previous && previous.grantedPermissionCount !== grantedPermissionCount ? "permission_review" : "install";
    previousByGrant.set(grantKey, { version, grantedPermissionCount });
    return { id: log.id, campaignId: log.campaignId, pluginId, actorUserId: log.actorUserId, operation, packageId: typeof after.packageId === "string" ? after.packageId : undefined, version, sandbox: typeof after.sandbox === "string" ? after.sandbox : undefined, grantedPermissionCount, requestedPermissionCount: requestedPermissions.length, missingPermissionCount: missingPermissions.length, createdAt: log.createdAt };
  });
  const versionChangeCount = operations.filter((operation) => operation.operation === "upgrade" || operation.operation === "rollback").length;
  const rollbackCount = operations.filter((operation) => operation.operation === "rollback").length;
  const permissionReviewCount = operations.filter((operation) => operation.operation === "permission_review" || operation.missingPermissionCount > 0).length;
  return { installCount: operations.length, versionChangeCount, rollbackCount, permissionReviewCount, byPlugin: countBy(operations, (operation) => operation.pluginId ?? "unknown"), byCampaign: countBy(operations, (operation) => operation.campaignId ?? "unknown"), recentInstalls: operations.slice(-10).reverse() };
}

function pluginCommandAuditSummary(log: AuditLog) {
  const after = isRecord(log.after) ? log.after : {};
  const storageMutation = isRecord(after.storageMutation) ? after.storageMutation : {};
  const setMutations = Array.isArray(storageMutation.set) ? storageMutation.set.length : 0;
  const deleteMutations = Array.isArray(storageMutation.deleted) ? storageMutation.deleted.length : 0;
  return { id: log.id, campaignId: log.campaignId, pluginId: typeof after.pluginId === "string" ? after.pluginId : log.targetId, command: typeof after.command === "string" ? after.command : undefined, packageId: typeof after.packageId === "string" ? after.packageId : undefined, version: typeof after.version === "string" ? after.version : undefined, sandbox: typeof after.sandbox === "string" ? after.sandbox : undefined, storageMutation: { set: setMutations, deleted: deleteMutations }, createdAt: log.createdAt };
}

function pluginCommandOperationsSummary(commandAuditLogs: AuditLog[], failedCommandAuditLogs: AuditLog[]) {
  const recentCommands = commandAuditLogs.slice(-25).map(pluginCommandAuditSummary);
  const recentFailures = failedCommandAuditLogs.slice(-25).map(pluginCommandFailureAuditSummary);
  const storageMutatingCommandCount = recentCommands.filter((command) => command.storageMutation.set > 0 || command.storageMutation.deleted > 0).length;
  return { actionRequired: failedCommandAuditLogs.length > 0, commandCount: commandAuditLogs.length, failedCommandCount: failedCommandAuditLogs.length, recentCommandCount: recentCommands.length, recentFailureCount: recentFailures.length, storageMutatingCommandCount, byPlugin: countBy(recentCommands, (command) => command.pluginId ?? "unknown"), failedByPlugin: countBy(recentFailures, (command) => command.pluginId ?? "unknown"), failedByReason: countBy(recentFailures, (command) => command.reason ?? "unknown"), byCampaign: countBy(recentCommands, (command) => command.campaignId ?? "unknown"), recentFailures: recentFailures.slice(-10).reverse() };
}

function pluginCommandFailureAuditSummary(log: AuditLog) {
  const after = isRecord(log.after) ? log.after : {};
  return { id: log.id, campaignId: log.campaignId, pluginId: typeof after.pluginId === "string" ? after.pluginId : log.targetId, command: typeof after.command === "string" ? after.command : undefined, reason: typeof after.reason === "string" ? after.reason : undefined, message: typeof after.message === "string" ? after.message : undefined, packageId: typeof after.packageId === "string" ? after.packageId : undefined, version: typeof after.version === "string" ? after.version : undefined, sandbox: typeof after.sandbox === "string" ? after.sandbox : undefined, createdAt: log.createdAt };
}

function pluginSecurityPostureSummary(packages: LoadedPlugin[]) {
  const commandCapablePackages = packages.filter((plugin) => (plugin.chatCommands?.length ?? 0) > 0);
  const manifestOnlyCommandPackages = commandCapablePackages.filter((plugin) => plugin.source.sandbox !== "vm");
  const unsignedPackages = packages.filter((plugin) => plugin.trust.status === "unsigned");
  const untrustedPackages = packages.filter((plugin) => plugin.trust.status === "untrusted");
  const trustBlockedPackages = packages.filter((plugin) => !plugin.trust.installable);
  const trustPolicy = packages[0]?.trust.policy ?? (process.env.OTTE_PLUGIN_TRUST_POLICY === "require_trusted" ? "require_trusted" : "allow_unsigned");
  const trustKeyCount = pluginTrustKeyCount();
  const allowUnsignedInProduction = process.env.NODE_ENV === "production" && trustPolicy !== "require_trusted";
  const trustedModeWithoutKeys = trustPolicy === "require_trusted" && trustKeyCount === 0;
  const actionReasons = [allowUnsignedInProduction ? "plugin_trust_policy_allows_unsigned_in_production" : undefined, trustedModeWithoutKeys ? "plugin_trust_keys_missing" : undefined, manifestOnlyCommandPackages.length > 0 ? "plugin_command_without_vm_sandbox" : undefined, trustBlockedPackages.length > 0 ? "plugin_trust_policy_blocks" : undefined, untrustedPackages.length > 0 ? "untrusted_plugin_packages" : undefined, unsignedPackages.length > 0 ? "unsigned_plugin_packages" : undefined].filter((reason): reason is string => Boolean(reason));
  const packageInfo = (plugin: LoadedPlugin) => ({ pluginId: plugin.id, name: plugin.name, version: plugin.version, packageId: plugin.source.packageId, sandbox: plugin.source.sandbox, trustStatus: plugin.trust.status, installable: plugin.trust.installable, errors: plugin.trust.errors.slice(0, 3) });
  return {
    actionRequired: actionReasons.length > 0,
    actionReasons,
    remediation: actionReasons.length > 0 ? "Require reviewed and trusted packages for production deployments, keep command-capable packages in the VM sandbox, and resolve unsigned or untrusted package inventory." : "Plugin packages are reviewed/trusted as required and command-capable packages use the VM sandbox.",
    runtimeConfig: { trustPolicy, trustKeyCount, trustKeysConfigured: trustKeyCount > 0, allowUnsignedInProduction, trustedModeWithoutKeys },
    vmSandboxPackageCount: packages.filter((plugin) => plugin.source.sandbox === "vm").length,
    manifestOnlyPackageCount: packages.filter((plugin) => plugin.source.sandbox === "manifest-only").length,
    commandCapablePackageCount: commandCapablePackages.length,
    manifestOnlyCommandPackageCount: manifestOnlyCommandPackages.length,
    trustedPackageCount: packages.filter((plugin) => plugin.trust.status === "trusted").length,
    unsignedPackageCount: unsignedPackages.length,
    untrustedPackageCount: untrustedPackages.length,
    trustBlockedPackageCount: trustBlockedPackages.length,
    unsignedSamples: unsignedPackages.slice(0, 5).map(packageInfo),
    untrustedSamples: untrustedPackages.slice(0, 5).map(packageInfo),
    nonVmCommandSamples: manifestOnlyCommandPackages.slice(0, 5).map(packageInfo),
  };
}

function pluginTrustKeyCount() {
  const value = process.env.OTTE_PLUGIN_TRUST_KEYS;
  if (!value?.trim()) return 0;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (isRecord(parsed)) return Object.values(parsed).filter((secret) => typeof secret === "string" && secret.length > 0).length;
  } catch {
    // Fall through to comma-separated key=secret parsing for simple env files.
  }
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => {
      const separator = entry.includes("=") ? "=" : ":";
      const [keyId, ...secretParts] = entry.split(separator);
      return Boolean(keyId?.trim() && secretParts.join(separator).trim());
    }).length;
}

function pluginPackageInventoryOperationsSummary(warnings: PluginInventoryWarning[]) {
  const duplicateVersions = warnings
    .filter((warning) => warning.code === "duplicate_plugin_package_version")
    .map((warning) => ({ pluginId: warning.pluginId, name: warning.name, version: warning.version, packageCount: warning.packageIds.length, packageIds: warning.packageIds, sourceTypes: warning.sourceTypes, registryUrls: warning.registryUrls }))
    .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.version.localeCompare(right.version))
    .slice(0, 20);
  return { actionRequired: duplicateVersions.length > 0, actionReasons: duplicateVersions.length > 0 ? ["duplicate_plugin_packages"] : [], duplicateVersionCount: duplicateVersions.length, duplicatePackageCount: duplicateVersions.reduce((sum, duplicate) => sum + duplicate.packageCount, 0), duplicateVersions };
}

function pluginOperationsActionReasons(totals: { loadErrorCount: number; blockedInstalledCount: number; missingInstalledCount: number; permissionDriftCount: number; incompatiblePackageCount: number; incompatibleInstalledCount: number }, reviewOperations: ReturnType<typeof pluginReviewOperationsSummary>, registryOperations: ReturnType<typeof pluginRegistryOperationsSummary>, compatibilityOperations: ReturnType<typeof pluginCompatibilityOperationsSummary>, securityPosture: ReturnType<typeof pluginSecurityPostureSummary>, commandOperations: ReturnType<typeof pluginCommandOperationsSummary>, inventoryOperations: ReturnType<typeof pluginPackageInventoryOperationsSummary>) {
  return [totals.loadErrorCount > 0 ? "load_errors" : undefined, totals.blockedInstalledCount > 0 ? "blocked_installs" : undefined, totals.missingInstalledCount > 0 ? "missing_installed_packages" : undefined, totals.permissionDriftCount > 0 ? "permission_drift" : undefined, compatibilityOperations.actionRequired ? "core_compatibility_drift" : undefined, reviewOperations.actionRequired ? "review_backlog" : undefined, commandOperations.actionRequired ? "plugin_command_failures" : undefined, ...inventoryOperations.actionReasons, ...securityPosture.actionReasons, ...registryOperations.actionReasons].filter((reason): reason is string => Boolean(reason));
}

function pluginOperationsRemediationQueue(input: { loadErrors: Array<{ packagePath: string; errors: string[] }>; installed: ReturnType<typeof pluginOperationalInstall>[]; permissionDrift: Array<{ campaignId: string; pluginId: string; name: string; installedVersion?: string; missingPermissions: PermissionName[] }>; reviewOperations: ReturnType<typeof pluginReviewOperationsSummary>; registryOperations: ReturnType<typeof pluginRegistryOperationsSummary>; compatibilityOperations: ReturnType<typeof pluginCompatibilityOperationsSummary>; securityPosture: ReturnType<typeof pluginSecurityPostureSummary>; commandOperations: ReturnType<typeof pluginCommandOperationsSummary>; inventoryOperations: ReturnType<typeof pluginPackageInventoryOperationsSummary>; storage: { nearLimitEntries: ReturnType<typeof pluginStoragePressureEntries>; maxValueBytes: number } }) {
  const remediations: Array<{ code: string; severity: "warning" | "error"; action: string; affectedCount: number; samples?: Array<Record<string, unknown>> }> = [];
  if (input.loadErrors.length > 0) {
    remediations.push({ code: "fix_plugin_load_errors", severity: "error", action: "Fix plugin package load errors or remove broken packages from the configured plugin root.", affectedCount: input.loadErrors.length, samples: input.loadErrors.slice(0, 3).map((error) => ({ packagePath: error.packagePath, errors: error.errors.slice(0, 3) })) });
  }
  const blockedInstalled = input.installed.filter((item) => item.status === "blocked");
  if (blockedInstalled.length > 0) {
    remediations.push({ code: "resolve_blocked_plugin_installs", severity: "error", action: "Resolve marketplace, trust, permission, or core compatibility blocks before installed plugins can execute.", affectedCount: blockedInstalled.length, samples: blockedInstalled.slice(0, 3).map((item) => ({ campaignId: item.campaignId, pluginId: item.pluginId, issues: item.issues.slice(0, 3) })) });
  }
  const missingInstalled = input.installed.filter((item) => item.status === "missing_package");
  if (missingInstalled.length > 0) {
    remediations.push({ code: "restore_missing_plugin_packages", severity: "error", action: "Restore missing plugin packages or uninstall stale campaign grants that point at unavailable packages.", affectedCount: missingInstalled.length, samples: missingInstalled.slice(0, 3).map((item) => ({ campaignId: item.campaignId, pluginId: item.pluginId, installedVersion: item.installedVersion })) });
  }
  if (input.permissionDrift.length > 0) {
    remediations.push({ code: "repair_plugin_permission_drift", severity: "warning", action: "Review installed plugin grants whose manifest now requests permissions that were not granted.", affectedCount: input.permissionDrift.length, samples: input.permissionDrift.slice(0, 3).map((item) => ({ campaignId: item.campaignId, pluginId: item.pluginId, missingPermissions: item.missingPermissions.slice(0, 3) })) });
  }
  if (input.compatibilityOperations.actionRequired) {
    remediations.push({ code: "resolve_plugin_core_drift", severity: "error", action: "Upgrade incompatible plugin packages or hold server upgrades until installed plugin core ranges are satisfied.", affectedCount: input.compatibilityOperations.incompatiblePackageCount + input.compatibilityOperations.incompatibleInstalledCount, samples: [...input.compatibilityOperations.packages.slice(0, 2).map((plugin) => ({ pluginId: plugin.pluginId, version: plugin.version, compatibleCore: plugin.compatibleCore })), ...input.compatibilityOperations.installed.slice(0, 2).map((plugin) => ({ campaignId: plugin.campaignId, pluginId: plugin.pluginId, installedVersion: plugin.installedVersion, compatibleCore: plugin.compatibleCore }))] });
  }
  if (input.reviewOperations.actionRequired) {
    remediations.push({ code: "review_marketplace_packages", severity: input.reviewOperations.blockedCount > 0 ? "error" : "warning", action: input.reviewOperations.remediation, affectedCount: input.reviewOperations.pendingCount + input.reviewOperations.rejectedCount + input.reviewOperations.blockedCount, samples: [...input.reviewOperations.pendingSamples, ...input.reviewOperations.blockedSamples].slice(0, 3).map((item) => ({ pluginId: item.pluginId, version: item.version, packageId: item.packageId, status: item.status, installBlock: item.installBlock })) });
  }
  if (input.commandOperations.actionRequired) {
    remediations.push({ code: "investigate_plugin_command_failures", severity: "error", action: "Inspect failed plugin command audit rows and disable, upgrade, or reconfigure plugins that fail at runtime.", affectedCount: input.commandOperations.failedCommandCount, samples: input.commandOperations.recentFailures.slice(0, 3).map((failure) => ({ campaignId: failure.campaignId, pluginId: failure.pluginId, command: failure.command, reason: failure.reason, message: failure.message, packageId: failure.packageId, version: failure.version })) });
  }
  if (input.securityPosture.actionRequired) {
    const commandSandboxRisk = input.securityPosture.manifestOnlyCommandPackageCount > 0;
    const blockedTrustRisk = input.securityPosture.trustBlockedPackageCount > 0 || input.securityPosture.untrustedPackageCount > 0;
    remediations.push({ code: "review_plugin_security_posture", severity: commandSandboxRisk || blockedTrustRisk ? "error" : "warning", action: input.securityPosture.remediation, affectedCount: input.securityPosture.manifestOnlyCommandPackageCount + input.securityPosture.trustBlockedPackageCount + input.securityPosture.untrustedPackageCount + input.securityPosture.unsignedPackageCount, samples: [...input.securityPosture.nonVmCommandSamples.map((plugin) => ({ ...plugin, issue: "command_without_vm_sandbox" })), ...input.securityPosture.untrustedSamples.map((plugin) => ({ ...plugin, issue: "untrusted_package" })), ...input.securityPosture.unsignedSamples.map((plugin) => ({ ...plugin, issue: "unsigned_package" }))].slice(0, 3) });
  }
  if (input.inventoryOperations.actionRequired) {
    remediations.push({ code: "dedupe_plugin_package_versions", severity: "warning", action: "Remove or rename duplicate plugin package versions so marketplace review, install, and command resolution select one package per plugin version.", affectedCount: input.inventoryOperations.duplicateVersionCount, samples: input.inventoryOperations.duplicateVersions.slice(0, 3).map((duplicate) => ({ pluginId: duplicate.pluginId, version: duplicate.version, packageCount: duplicate.packageCount, packageIds: duplicate.packageIds.slice(0, 5), sourceTypes: duplicate.sourceTypes })) });
  }
  const registrySyncIssues = input.registryOperations.configured.filter((registry) => registry.status !== "synced");
  const registryConfigSamples = [...input.registryOperations.runtimeConfig.invalidUrlConfig.map((env) => ({ env, reason: "invalid_url", count: input.registryOperations.runtimeConfig.invalidUrlCount })), ...input.registryOperations.runtimeConfig.insecureUrlConfig.map((env) => ({ env, reason: "insecure_production_url", count: input.registryOperations.runtimeConfig.insecureUrlCount })), ...input.registryOperations.runtimeConfig.invalidNumericConfig.map((env) => ({ env, reason: "invalid_number" }))];
  if (registrySyncIssues.length > 0 || registryConfigSamples.length > 0) {
    remediations.push({ code: "sync_plugin_registries", severity: registrySyncIssues.some((registry) => registry.status === "failed") || input.registryOperations.runtimeConfig.invalidUrlConfig.length > 0 || input.registryOperations.runtimeConfig.invalidNumericConfig.length > 0 ? "error" : "warning", action: "Fix plugin registry URL configuration, sync configured registries, and resolve fetch/import errors so marketplace inventory is current.", affectedCount: registrySyncIssues.length + input.registryOperations.runtimeConfig.invalidUrlCount + input.registryOperations.runtimeConfig.insecureUrlCount + input.registryOperations.runtimeConfig.invalidNumericConfig.length, samples: [...registryConfigSamples, ...registrySyncIssues.slice(0, 3).map((registry) => ({ registryUrl: registry.registryUrl, status: registry.status, lastErrors: registry.lastErrors.slice(0, 3) }))].slice(0, 3) });
  }
  if (input.registryOperations.communityDistributionNeedsReviewPolicy) {
    remediations.push({ code: "require_review_for_community_registries", severity: "warning", action: "Set OTTE_PLUGIN_REVIEW_POLICY=require_approved before enabling production community plugin registries so every distributed package version gets explicit admin review.", affectedCount: input.registryOperations.configuredRegistryCount + input.registryOperations.syncedPackageCount, samples: [...input.registryOperations.configured.slice(0, 2).map((registry) => ({ registryUrl: registry.registryUrl, status: registry.status })), ...input.registryOperations.unconfiguredPackages.slice(0, 2).map((plugin) => ({ pluginId: plugin.pluginId, packageId: plugin.packageId, registryUrl: plugin.registryUrl }))].slice(0, 3) });
  }
  const staleRegistries = input.registryOperations.configured.filter((registry) => registry.status === "synced" && registry.stale);
  if (staleRegistries.length > 0) {
    remediations.push({ code: "refresh_stale_plugin_registries", severity: "warning", action: "Refresh stale plugin registries so marketplace package inventory and review state reflect the current upstream catalogs.", affectedCount: staleRegistries.length, samples: staleRegistries.slice(0, 3).map((registry) => ({ registryUrl: registry.registryUrl, lastSyncAt: registry.lastSyncAt, syncAgeSeconds: registry.syncAgeSeconds, staleThresholdSeconds: input.registryOperations.staleThresholdSeconds })) });
  }
  if (input.registryOperations.unconfiguredRegistryPackageCount > 0) {
    remediations.push({ code: "remove_unconfigured_registry_packages", severity: "warning", action: "Remove registry-sourced plugin packages whose origin registry is no longer configured, or restore that registry URL.", affectedCount: input.registryOperations.unconfiguredRegistryPackageCount, samples: input.registryOperations.unconfiguredPackages.slice(0, 3).map((plugin) => ({ pluginId: plugin.pluginId, packageId: plugin.packageId, registryUrl: plugin.registryUrl })) });
  }
  if (input.storage.nearLimitEntries.length > 0) {
    remediations.push({ code: "trim_plugin_storage_pressure", severity: "warning", action: "Trim or migrate plugin storage entries near the per-value limit before command writes start failing.", affectedCount: input.storage.nearLimitEntries.length, samples: input.storage.nearLimitEntries.slice(0, 3).map((entry) => ({ campaignId: entry.campaignId, pluginId: entry.pluginId, key: entry.key, sizeBytes: entry.sizeBytes, maxValueBytes: input.storage.maxValueBytes, updatedByType: entry.updatedByType, updatedAt: entry.updatedAt })) });
  }
  return remediations.sort((left, right) => severityRank(right.severity) - severityRank(left.severity) || right.affectedCount - left.affectedCount || left.code.localeCompare(right.code)).slice(0, 12);
}

function pluginCompatibilityOperationsSummary(packages: LoadedPlugin[], installed: ReturnType<typeof pluginOperationalInstall>[]) {
  const incompatiblePackages = packages.filter((plugin) => !pluginCoreRangeSatisfied(plugin.compatibleCore));
  const incompatibleInstalled = installed.filter((plugin) => plugin.status !== "missing_package" && plugin.compatibleCore && !plugin.compatibleCore.satisfied);
  return {
    actionRequired: incompatiblePackages.length > 0 || incompatibleInstalled.length > 0,
    coreVersion: CORE_COMPATIBILITY_VERSION,
    incompatiblePackageCount: incompatiblePackages.length,
    incompatibleInstalledCount: incompatibleInstalled.length,
    packages: incompatiblePackages
      .map((plugin) => ({ pluginId: plugin.id, name: plugin.name, version: plugin.version, packageId: plugin.source.packageId, sourceType: plugin.source.type, compatibleCore: plugin.compatibleCore }))
      .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.version.localeCompare(right.version))
      .slice(0, 20),
    installed: incompatibleInstalled
      .map((plugin) => ({ campaignId: plugin.campaignId, pluginId: plugin.pluginId, installedVersion: plugin.installedVersion, compatibleCore: plugin.compatibleCore?.range }))
      .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.campaignId.localeCompare(right.campaignId))
      .slice(0, 20),
  };
}

function pluginRegistryOperationsSummary(store: StateStore, packages: LoadedPlugin[]) {
  const configuredRegistries = configuredPluginRegistryUrls();
  const runtimeConfig = pluginRegistryRuntimeConfig();
  const configuredRegistrySet = new Set(configuredRegistries);
  const registryPackages = packages.filter((plugin) => plugin.source.type === "registry" && plugin.source.registryUrl);
  const packageCountByRegistry = countBy(registryPackages, (plugin) => plugin.source.registryUrl ?? "unknown");
  const latestSyncByRegistry = latestPluginRegistrySyncByRegistry(store);
  const staleThresholdSeconds = pluginRegistryStaleThresholdSeconds();
  const nowMs = Date.now();
  const configured = configuredRegistries.map((registryUrl) => {
    const latestSync = latestSyncByRegistry.get(registryUrl);
    const errorCount = latestSync?.errors.length ?? 0;
    const syncAgeSeconds = latestSync ? timestampAgeSeconds(latestSync.createdAt, nowMs) : undefined;
    const stale = latestSync && errorCount === 0 && typeof syncAgeSeconds === "number" ? syncAgeSeconds >= staleThresholdSeconds : false;
    return { registryUrl, status: latestSync ? (errorCount > 0 ? "failed" : "synced") : "never_synced", syncedPackageCount: packageCountByRegistry[registryUrl] ?? 0, lastSyncAt: latestSync?.createdAt, syncAgeSeconds, stale, lastImported: latestSync?.imported ?? [], lastErrors: latestSync?.errors ?? [] };
  });
  const unconfiguredRegistryPackages = registryPackages.filter((plugin) => !configuredRegistrySet.has(plugin.source.registryUrl ?? ""));
  const staleConfiguredRegistries = configured.filter((registry) => registry.stale);
  const syncAges = configured.map((registry) => registry.syncAgeSeconds).filter((age): age is number => typeof age === "number");
  const communityDistributionNeedsReviewPolicy = process.env.NODE_ENV === "production" && pluginReviewPolicyMode() !== "require_approved" && (configuredRegistries.length > 0 || registryPackages.length > 0);
  const actionReasons = [runtimeConfig.invalidUrlConfig.length > 0 ? "plugin_registry_url_config_invalid" : undefined, runtimeConfig.insecureUrlConfig.length > 0 ? "plugin_registry_url_insecure" : undefined, runtimeConfig.invalidNumericConfig.length > 0 ? "plugin_registry_numeric_config_invalid" : undefined, communityDistributionNeedsReviewPolicy ? "community_registry_review_policy_permissive" : undefined, configured.some((registry) => registry.status === "never_synced") ? "configured_registry_unsynced" : undefined, configured.some((registry) => registry.status === "failed") ? "registry_sync_errors" : undefined, staleConfiguredRegistries.length > 0 ? "stale_plugin_registry_sync" : undefined, unconfiguredRegistryPackages.length > 0 ? "unconfigured_registry_packages" : undefined].filter((reason): reason is string => Boolean(reason));
  return {
    actionRequired: actionReasons.length > 0,
    actionReasons,
    runtimeConfig,
    communityDistributionNeedsReviewPolicy,
    configuredRegistryCount: configuredRegistries.length,
    syncedPackageCount: registryPackages.length,
    staleThresholdSeconds,
    staleConfiguredRegistryCount: staleConfiguredRegistries.length,
    oldestSyncAgeSeconds: syncAges.length > 0 ? Math.max(...syncAges) : 0,
    staleConfiguredRegistries: staleConfiguredRegistries
      .map((registry) => ({ registryUrl: registry.registryUrl, status: registry.status, syncedPackageCount: registry.syncedPackageCount, lastSyncAt: registry.lastSyncAt, syncAgeSeconds: registry.syncAgeSeconds ?? 0 }))
      .sort((left, right) => right.syncAgeSeconds - left.syncAgeSeconds || left.registryUrl.localeCompare(right.registryUrl))
      .slice(0, 20),
    packageCountByRegistry,
    unconfiguredRegistryPackageCount: unconfiguredRegistryPackages.length,
    unconfiguredPackages: unconfiguredRegistryPackages
      .map((plugin) => ({ pluginId: plugin.id, name: plugin.name, version: plugin.version, packageId: plugin.source.packageId, registryUrl: plugin.source.registryUrl ?? "unknown", syncedAt: plugin.source.syncedAt }))
      .sort((left, right) => left.registryUrl.localeCompare(right.registryUrl) || left.pluginId.localeCompare(right.pluginId) || left.version.localeCompare(right.version))
      .slice(0, 20),
    configured,
  };
}

function pluginRegistryStaleThresholdSeconds() {
  return envNumber("OTTE_PLUGIN_REGISTRY_STALE_SECONDS") ?? PLUGIN_REGISTRY_STALE_SECONDS;
}

function pluginRegistryRuntimeConfig() {
  const entries = (process.env.OTTE_PLUGIN_REGISTRY_URLS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  let invalidCount = 0;
  let insecureProductionCount = 0;
  for (const entry of entries) {
    try {
      const url = new URL(entry);
      const valid = url.protocol === "http:" || url.protocol === "https:";
      if (!valid) {
        invalidCount += 1;
        continue;
      }
      if (process.env.NODE_ENV === "production" && url.protocol === "http:" && !isLocalhostRuntimeUrl(url)) insecureProductionCount += 1;
    } catch {
      invalidCount += 1;
    }
  }
  const numericConfig = [runtimeNumberEnv("OTTE_PLUGIN_REGISTRY_STALE_SECONDS"), runtimeNumberEnv("OTTE_PLUGIN_REGISTRY_TIMEOUT_MS")];
  const invalidNumericConfig = numericConfig.filter((item) => item.configured && item.value === undefined).map((item) => item.name);
  return { configuredEntryCount: entries.length, validConfiguredCount: configuredPluginRegistryUrls().length, invalidUrlConfig: invalidCount > 0 ? ["OTTE_PLUGIN_REGISTRY_URLS"] : [], invalidUrlCount: invalidCount, insecureUrlConfig: insecureProductionCount > 0 ? ["OTTE_PLUGIN_REGISTRY_URLS"] : [], insecureUrlCount: insecureProductionCount, invalidNumericConfig };
}

function latestPluginRegistrySyncByRegistry(store: StateStore) {
  const latest = new Map<string, { registryUrl: string; createdAt: string; imported: string[]; errors: string[] }>();
  const logs = store.state.auditLogs
    .filter((log) => log.action === "admin.pluginRegistry.sync" || log.action === "plugin.registrySync")
    .slice()
    .sort(sortTimestampsDesc);
  for (const log of logs) {
    const registries = pluginRegistrySyncAuditRegistries(log.after);
    for (const registry of registries) {
      if (!latest.has(registry.registryUrl)) latest.set(registry.registryUrl, { ...registry, createdAt: log.createdAt });
    }
  }
  return latest;
}

function pluginRegistrySyncAuditRegistries(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.registries)) return [];
  return value.registries
    .filter(isRecord)
    .map((registry) => {
      const registryUrl = typeof registry.registryUrl === "string" ? registry.registryUrl : undefined;
      if (!registryUrl) return undefined;
      return { registryUrl, imported: Array.isArray(registry.imported) ? registry.imported.filter((entry): entry is string => typeof entry === "string") : [], errors: Array.isArray(registry.errors) ? registry.errors.map((error) => (isRecord(error) && Array.isArray(error.errors) ? error.errors.join("; ") : String(error))).filter(Boolean) : [] };
    })
    .filter((registry): registry is { registryUrl: string; imported: string[]; errors: string[] } => Boolean(registry));
}

function pluginReviewOperationsSummary(plugins: ReturnType<typeof adminPluginReviewSnapshot>["plugins"]) {
  const nowMs = Date.now();
  const pending = plugins.filter((item) => item.review.status === "pending");
  const approved = plugins.filter((item) => item.review.status === "approved");
  const rejected = plugins.filter((item) => item.review.status === "rejected");
  const blocked = plugins.filter((item) => !item.installable);
  const pendingAges = pending
    .map((item) => {
      const createdAt = Date.parse(item.review.createdAt);
      return Number.isFinite(createdAt) ? Math.max(0, Math.floor((nowMs - createdAt) / (24 * 60 * 60 * 1000))) : undefined;
    })
    .filter((age): age is number => age !== undefined);
  return { actionRequired: pending.length > 0 || rejected.length > 0 || blocked.length > 0, actionReasons: pluginReviewOperationActionReasons(pending.length, rejected.length, blocked.length), remediation: pluginReviewOperationRemediation(pending.length, rejected.length, blocked.length), approvalCoverageRate: ratio(approved.length, plugins.length), pendingCount: pending.length, approvedCount: approved.length, rejectedCount: rejected.length, blockedCount: blocked.length, oldestPendingAgeDays: pendingAges.length > 0 ? Math.max(...pendingAges) : 0, sourceCounts: countBy(plugins, (item) => item.source.type), pendingSamples: pluginReviewOperationSamples(pending, nowMs), approvedSamples: pluginReviewOperationSamples(approved, nowMs), rejectedSamples: pluginReviewOperationSamples(rejected, nowMs), blockedSamples: pluginReviewOperationSamples(blocked, nowMs) };
}

function pluginReviewOperationActionReasons(pendingCount: number, rejectedCount: number, blockedCount: number) {
  return [pendingCount > 0 ? "pending_marketplace_reviews" : undefined, rejectedCount > 0 ? "rejected_marketplace_packages" : undefined, blockedCount > 0 ? "blocked_marketplace_packages" : undefined].filter((reason): reason is string => Boolean(reason));
}

function pluginReviewOperationRemediation(pendingCount: number, rejectedCount: number, blockedCount: number) {
  if (pendingCount > 0) return "Approve trusted package versions or reject packages that should not install.";
  if (rejectedCount > 0) return "Confirm rejected packages are intentionally blocked or reset them to pending for re-review.";
  if (blockedCount > 0) return "Resolve trust or review blocks before allowing campaign installation or execution.";
  return "No marketplace review action is required.";
}

function pluginReviewOperationSamples(plugins: ReturnType<typeof adminPluginReviewSnapshot>["plugins"], nowMs: number) {
  return plugins
    .map((item) => {
      const createdAtMs = Date.parse(item.review.createdAt);
      return { reviewKey: item.review.reviewKey, pluginId: item.plugin.id, name: item.plugin.name, version: item.plugin.version, packageId: item.source.packageId, sourceType: item.source.type, status: item.review.status, installBlock: item.installBlock, createdAt: item.review.createdAt, ageDays: Number.isFinite(createdAtMs) ? Math.max(0, Math.floor((nowMs - createdAtMs) / (24 * 60 * 60 * 1000))) : 0 };
    })
    .sort((left, right) => right.ageDays - left.ageDays || left.name.localeCompare(right.name) || left.version.localeCompare(right.version))
    .slice(0, 5);
}

export async function syncPluginRegistriesForRequest(pluginRegistry: PluginRuntimeRegistry, registryUrl: string | undefined, reply: FastifyReply) {
  const configuredRegistries = configuredPluginRegistryUrls();
  if (!configuredRegistries.length) return badRequest(reply, "No plugin registries are configured");
  const requestedRegistry = registryUrl ? normalizeConfiguredPluginRegistryUrl(registryUrl) : undefined;
  if (registryUrl && !requestedRegistry) return badRequest(reply, "Plugin registryUrl must be a valid http or https URL");
  if (requestedRegistry && !configuredRegistries.includes(requestedRegistry)) return forbidden(reply, "Plugin registryUrl is not configured for this server");
  const registryUrls = requestedRegistry ? [requestedRegistry] : configuredRegistries;
  const registries = [];
  for (const url of registryUrls) registries.push(await pluginRegistry.syncRemoteRegistry(url));
  const imported = registries.flatMap((registry) => registry.imported);
  return { syncedAt: nowIso(), registries, plugins: imported };
}

function pluginOperationalInstall(store: StateStore, pluginRegistry: PluginRuntimeRegistry, grant: PermissionGrant) {
  const installedVersion = pluginVersionFromGrant(grant);
  const plugin = pluginRegistry.find(grant.subjectId, installedVersion);
  const storageEntryCount = store.state.pluginStorage.filter((entry) => entry.campaignId === grant.campaignId && entry.pluginId === grant.subjectId).length;
  if (!plugin) {
    return { campaignId: grant.campaignId, pluginId: grant.subjectId, installedVersion, status: "missing_package" as const, grantedPermissions: [...grant.permissions], missingManifestPermissions: [], storageEntryCount, issues: ["installed_plugin_package_missing"] };
  }
  const compatibleCore = pluginCoreCompatibilityInfo(plugin);
  const reviewBlock = pluginReviewInstallBlock(store, plugin);
  const trustBlock = plugin.trust.installable ? undefined : pluginTrustErrorMessage(plugin);
  const identityBlock = pluginGrantIdentityBlock(grant, plugin);
  const missingManifestPermissions = plugin.permissions.filter((permission) => !grant.permissions.includes(permission));
  const compatibilityBlock = pluginCoreCompatibilityBlock(plugin);
  const issues = [trustBlock ? "trust_policy_blocked" : undefined, reviewBlock ? "marketplace_review_blocked" : undefined, identityBlock ? "package_identity_drift" : undefined, missingManifestPermissions.length > 0 ? "manifest_permission_not_granted" : undefined, compatibilityBlock ? "core_compatibility_drift" : undefined].filter((issue): issue is string => Boolean(issue));
  return { campaignId: grant.campaignId, pluginId: plugin.id, name: plugin.name, installedVersion: plugin.version, latestVersion: plugin.distribution.latestVersion, updateAvailable: plugin.version !== plugin.distribution.latestVersion, status: trustBlock || reviewBlock || identityBlock || compatibilityBlock ? ("blocked" as const) : ("healthy" as const), grantedPermissions: [...grant.permissions], requestedPermissions: [...plugin.permissions], missingManifestPermissions, compatibleCore, source: { ...plugin.source }, trust: { ...plugin.trust, errors: [...plugin.trust.errors], signature: plugin.trust.signature ? { ...plugin.trust.signature } : undefined }, marketplaceReview: publicPluginReviewInfo(plugin, pluginReviewForDisplay(store, plugin)), storageEntryCount, issues, blocks: [trustBlock, reviewBlock, identityBlock, compatibilityBlock].filter((block): block is string => Boolean(block)) };
}

function configuredPluginRegistryUrls(): string[] {
  const urls = (process.env.OTTE_PLUGIN_REGISTRY_URLS ?? "")
    .split(",")
    .map((entry) => normalizeConfiguredPluginRegistryUrl(entry))
    .filter((entry): entry is string => Boolean(entry));
  return [...new Set(urls)];
}

function normalizeConfiguredPluginRegistryUrl(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}
