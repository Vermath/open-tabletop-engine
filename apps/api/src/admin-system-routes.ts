import type { AdminRouteDependencies } from "./admin-route-types.js";
import { countBy } from "./collection-counts.js";
import { isRecord } from "./route-input.js";
import { nowIso } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdCharacterOrigins,
  dnd5eSrdMonsterActorData,
  type SystemManifest,
  declarativeSystemCapabilities,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { registeredSystems, systemRuntimeCapabilities } from "./registries.js";
import type { StateStore } from "./store.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import {
  DEFAULT_SYSTEM_ID,
  hasSystemRuntimeCapability,
  characterTemplatesForSystem,
  compendiumEntriesForSystem,
  encounterThreatsForSystem,
} from "./system-catalog.js";

export function registerAdminSystemRoutes(app: FastifyInstance, dependencies: AdminRouteDependencies) {
  const { store, requireServerAdmin, appendReadAudit } = dependencies;

  app.get("/api/v1/admin/systems/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = adminSystemOperations(store);
    appendReadAudit(adminUserId, {
      action: "admin.systemOperations.inspect",
      targetType: "system_operations",
      after: {
        totals: operations.totals,
        actionRequired: operations.actionRequired,
        actionReasons: operations.actionReasons,
      },
    });
    return operations;
  });
}

// Build each grouping once per report, including usage of uninstalled systems.
function groupUsage<T>(records: readonly T[], key: (record: T) => string) {
  const bySystem = new Map<string, T[]>();
  for (const record of records) {
    const systemId = key(record);
    const existing = bySystem.get(systemId);
    if (existing) existing.push(record);
    else bySystem.set(systemId, [record]);
  }
  return {
    forSystem: (systemId: string) => bySystem.get(systemId) ?? [],
    counts: Object.fromEntries([...bySystem].map(([id, entries]) => [id, entries.length])),
  };
}

function adminSystemOperations(store: StateStore) {
  const manifests = registeredSystems(store.state);
  const campaigns = groupUsage(
    store.state.campaigns,
    (campaign) => campaign.defaultSystemId ?? DEFAULT_SYSTEM_ID,
  );
  const actors = groupUsage(store.state.actors, (actor) => actor.systemId);
  const itemSystemCounts = countBy(store.state.items, (item) => item.systemId);
  const systems = manifests.map((system) => {
    const systemActors = actors.forSystem(system.id);
    const campaignIds = campaigns.forSystem(system.id).map((campaign) => campaign.id);
    return systemOperationsSummary(system, {
      activeCampaignCount: campaignIds.length,
      actorCount: systemActors.length,
      itemCount: Object.hasOwn(itemSystemCounts, system.id) ? itemSystemCounts[system.id]! : 0,
      actorTypeCounts: countBy(systemActors, (actor) => actor.type),
      campaignIds,
    });
  });
  const issueCount = systems.reduce((total, system) => total + system.issues.length, 0);
  const productionReadiness = systemProductionReadinessSummary(systems);
  const productionGapCounts = systemProductionGapCounts(systems);
  const activityOperations = systemActivityOperationsSummary(store, systems);
  const promotionBlockers = systemPromotionBlockers(systems);
  const actionReasons = systemOperationsActionReasons(issueCount, productionReadiness, activityOperations);
  return {
    generatedAt: nowIso(),
    actionRequired: actionReasons.length > 0,
    actionReasons,
    totals: {
      installedSystemCount: manifests.length,
      activeCampaignCount: store.state.campaigns.length,
      actorCount: store.state.actors.length,
      itemCount: store.state.items.length,
      systemsWithActors: systems.filter((system) => system.usage.actorCount > 0).length,
      systemsWithContentIssues: systems.filter((system) => system.issues.length > 0).length,
      issueCount,
    },
    productionReadiness,
    activeSystemCounts: campaigns.counts,
    actorSystemCounts: actors.counts,
    itemSystemCounts,
    activityOperations,
    productionGapCounts,
    promotionBlockers,
    remediationQueue: systemOperationsRemediationQueue(productionGapCounts, activityOperations),
    systems,
  };
}

function systemOperationsActionReasons(
  issueCount: number,
  productionReadiness: ReturnType<typeof systemProductionReadinessSummary>,
  activityOperations: ReturnType<typeof systemActivityOperationsSummary>,
) {
  return [
    issueCount > 0 ? "system_content_issues" : undefined,
    productionReadiness.actionRequired ? "non_primary_runtime_in_use" : undefined,
    activityOperations.nonPrimaryActivityCount > 0 ? "non_primary_runtime_recent_activity" : undefined,
  ].filter((reason): reason is string => Boolean(reason));
}

function systemOperationsSummary(
  system: SystemManifest,
  usage: {
    activeCampaignCount: number;
    actorCount: number;
    itemCount: number;
    actorTypeCounts: Record<string, number>;
    campaignIds: string[];
  },
) {
  const templates = hasSystemRuntimeCapability(system.id, "character-templates")
    ? characterTemplatesForSystem(system.id)
    : [];
  const compendium = hasSystemRuntimeCapability(system.id, "compendium")
    ? compendiumEntriesForSystem(system.id)
    : [];
  const threats = hasSystemRuntimeCapability(system.id, "encounter-builder")
    ? encounterThreatsForSystem(system.id)
    : [];
  const issues = systemOperationsIssues(system, templates.length, compendium.length, threats.length);
  const readiness = systemProductionReadiness(
    system.id,
    usage.activeCampaignCount,
    usage.actorCount,
    usage.itemCount,
  );
  const capabilityEvidence = systemCapabilityEvidence(system.id, compendium, threats);
  const runtimeCapabilities =
    system.definition?.kind === "declarative-v1"
      ? declarativeSystemCapabilities(structuredClone(system))
      : systemRuntimeCapabilities(system.id);
  const compendiumTypeCounts = countBy<{ type: string }>(compendium, (entry) => entry.type);
  const coverage = {
    characterTemplateCount: templates.length,
    compendiumEntryCount: compendium.length,
    compendiumTypeCounts,
    conditionEntryCount: compendiumTypeCounts.condition ?? 0,
    encounterThreatCount: threats.length,
    supportsOrigins: capabilityEvidence.origins.count > 0,
    supportsMonsterCreation: capabilityEvidence.monsterCreation.count > 0,
    supportsEquipmentPurchase: capabilityEvidence.equipmentPurchase.count > 0,
    supportsCharacterImport: runtimeCapabilities.includes("character-import"),
    supportsAdvancement: runtimeCapabilities.includes("advancement"),
    supportsRest: runtimeCapabilities.includes("rest"),
    supportsEncounterPlanning: threats.length > 0,
    supportsCompendium: compendium.length > 0,
    capabilityEvidence,
  };
  const productionCapability = systemProductionCapabilitySummary(coverage);
  const productionGaps = systemProductionGaps(readiness, coverage, issues);
  return {
    id: system.id,
    name: system.name,
    version: system.version,
    compatibleCore: system.compatibleCore,
    readiness,
    usage,
    manifest: {
      hasClientEntrypoint: Boolean(system.entrypoints.client),
      hasServerEntrypoint: Boolean(system.entrypoints.server),
      hasActorSchema: Boolean(system.schemas.actor),
      hasItemSchema: Boolean(system.schemas.item),
      permissionCount: system.permissions.length,
      permissions: [...system.permissions],
    },
    coverage,
    productionCapability,
    issues,
    productionGaps,
  };
}

function systemProductionCapabilitySummary(coverage: {
  characterTemplateCount: number;
  compendiumEntryCount: number;
  conditionEntryCount: number;
  encounterThreatCount: number;
  supportsOrigins: boolean;
  supportsMonsterCreation: boolean;
  supportsEquipmentPurchase: boolean;
  supportsCharacterImport: boolean;
  supportsAdvancement: boolean;
  supportsRest: boolean;
  supportsEncounterPlanning: boolean;
  supportsCompendium: boolean;
  capabilityEvidence?: ReturnType<typeof systemCapabilityEvidence>;
}) {
  const capabilities = [
    {
      code: "character_templates",
      label: "Character templates",
      supported: coverage.characterTemplateCount > 0,
      evidenceCount: coverage.characterTemplateCount,
      remediation: "Add at least one production-ready character template with starting data and items.",
    },
    {
      code: "compendium",
      label: "Compendium content",
      supported: coverage.supportsCompendium,
      evidenceCount: coverage.compendiumEntryCount,
      remediation:
        "Add bounded compendium entries for actions, gear, conditions, and runtime-specific resources.",
    },
    {
      code: "conditions",
      label: "Condition catalog",
      supported: coverage.conditionEntryCount > 0,
      evidenceCount: coverage.conditionEntryCount,
      remediation: "Add condition entries plus apply/remove behavior and sheet/roll integration.",
    },
    {
      code: "encounter_threats",
      label: "Encounter threats",
      supported: coverage.encounterThreatCount > 0,
      evidenceCount: coverage.encounterThreatCount,
      remediation: "Add threat or bestiary entries with encounter math metadata.",
    },
    {
      code: "origin_builder",
      label: "Origin builder",
      supported: coverage.supportsOrigins,
      evidenceCount: coverage.capabilityEvidence?.origins.count ?? 0,
      evidenceSamples: coverage.capabilityEvidence?.origins.samples ?? [],
      remediation: "Add guided background/species or equivalent origin choices with validation.",
    },
    {
      code: "monster_creation",
      label: "Monster creation",
      supported: coverage.supportsMonsterCreation,
      evidenceCount: coverage.capabilityEvidence?.monsterCreation.count ?? 0,
      evidenceSamples: coverage.capabilityEvidence?.monsterCreation.samples ?? [],
      remediation: "Wire threat entries into adversary actor creation and action quick rolls.",
    },
    {
      code: "equipment_purchase",
      label: "Equipment purchase",
      supported: coverage.supportsEquipmentPurchase,
      evidenceCount: coverage.capabilityEvidence?.equipmentPurchase.count ?? 0,
      evidenceSamples: coverage.capabilityEvidence?.equipmentPurchase.samples ?? [],
      remediation: "Add priced gear, currency mutation, inventory creation, and insufficient-funds checks.",
    },
    {
      code: "character_import",
      label: "Character import",
      supported: coverage.supportsCharacterImport,
      evidenceCount: coverage.supportsCharacterImport ? 1 : 0,
      remediation: "Add normalized import with compendium-backed items and conditions.",
    },
    {
      code: "advancement",
      label: "Advancement",
      supported: coverage.supportsAdvancement,
      evidenceCount: coverage.supportsAdvancement ? 1 : 0,
      remediation: "Add guided advancement options and validated level-up mutations.",
    },
    {
      code: "rest_recovery",
      label: "Rest recovery",
      supported: coverage.supportsRest,
      evidenceCount: coverage.supportsRest ? 1 : 0,
      remediation: "Add short/long rest recovery for HP and system resources.",
    },
    {
      code: "encounter_planning",
      label: "Encounter planning",
      supported: coverage.supportsEncounterPlanning,
      evidenceCount: coverage.supportsEncounterPlanning ? coverage.encounterThreatCount : 0,
      remediation: "Add party budget math, threat selection, and optional encounter persistence.",
    },
  ];
  const supportedCapabilityCount = capabilities.filter((capability) => capability.supported).length;
  return {
    capabilityCount: capabilities.length,
    supportedCapabilityCount,
    coverageRate: ratio(supportedCapabilityCount, capabilities.length),
    missingCapabilities: capabilities
      .filter((capability) => !capability.supported)
      .map((capability) => ({
        code: capability.code,
        label: capability.label,
        remediation: capability.remediation,
      })),
    capabilities,
  };
}

function systemActivityOperationsSummary(
  store: StateStore,
  systems: Array<{ id: string; name: string; readiness: ReturnType<typeof systemProductionReadiness> }>,
) {
  const systemById = new Map(systems.map((system) => [system.id, system]));
  const activityLogs = store.state.auditLogs
    .filter(
      (log) =>
        log.action === "system.actor.roll" ||
        log.action === "system.actor.rest" ||
        log.action === "system.actor.advance",
    )
    .sort(sortTimestampsDesc);
  const rows = activityLogs
    .map((log) => {
      const after = isRecord(log.after) ? log.after : {};
      const systemId = typeof after.systemId === "string" ? after.systemId : undefined;
      const system = systemId ? systemById.get(systemId) : undefined;
      return {
        auditLogId: log.id,
        action: log.action,
        campaignId: log.campaignId,
        actorUserId: log.actorUserId,
        systemId,
        systemName: system?.name,
        productionReady: system?.readiness.productionReady ?? false,
        actorId: typeof after.actorId === "string" ? after.actorId : log.targetId,
        actorType: typeof after.actorType === "string" ? after.actorType : undefined,
        rollId: typeof after.rollId === "string" ? after.rollId : undefined,
        label: typeof after.label === "string" ? after.label : undefined,
        restType: typeof after.restType === "string" ? after.restType : undefined,
        optionId: typeof after.optionId === "string" ? after.optionId : undefined,
        consumeResources: after.consumeResources === true,
        applyEffect: after.applyEffect === true,
        hasUsage: after.hasUsage === true,
        hasEffect: after.hasEffect === true,
        createdAt: log.createdAt,
      };
    })
    .filter((row) => row.systemId);
  const nonPrimaryRows = rows.filter((row) => !row.productionReady);
  const systemsWithRecentActivity = [
    ...new Set(
      nonPrimaryRows.map((row) => row.systemId).filter((systemId): systemId is string => Boolean(systemId)),
    ),
  ];
  return {
    activityCount: rows.length,
    nonPrimaryActivityCount: nonPrimaryRows.length,
    systemsWithRecentActivity,
    actionCounts: countBy(rows, (row) => row.action),
    nonPrimaryActionCounts: countBy(nonPrimaryRows, (row) => row.action),
    systemCounts: countBy(rows, (row) => row.systemId ?? "unknown"),
    nonPrimarySystemCounts: countBy(nonPrimaryRows, (row) => row.systemId ?? "unknown"),
    recentActivity: rows.slice(0, 12),
    recentNonPrimaryActivity: nonPrimaryRows.slice(0, 12),
  };
}

function systemCapabilityEvidence(
  systemId: string,
  compendium: ReadonlyArray<{ id: string; name: string; data?: Record<string, unknown> }>,
  threats: ReadonlyArray<{ id: string; name: string }>,
) {
  if (systemId !== DND_5E_SRD_SYSTEM_ID) {
    return {
      origins: { count: 0, samples: [] as string[] },
      monsterCreation: { count: 0, samples: [] as string[] },
      equipmentPurchase: { count: 0, samples: [] as string[] },
    };
  }
  const origins = dnd5eSrdCharacterOrigins();
  const monsterCreationThreats = threats.filter((threat) => Boolean(dnd5eSrdMonsterActorData(threat.id)));
  const purchasableEntries = compendium.filter((entry) => {
    const data = entry.data ?? {};
    return (
      Number.isFinite(Number(data.costGp)) &&
      Number(data.costGp) >= 0 &&
      typeof data.equipmentCategory === "string"
    );
  });
  return {
    origins: {
      count: origins.backgrounds.length + origins.species.length,
      samples: [
        ...origins.backgrounds.slice(0, 2).map((origin) => `background:${origin.id}`),
        ...origins.species.slice(0, 2).map((origin) => `species:${origin.id}`),
      ],
    },
    monsterCreation: {
      count: monsterCreationThreats.length,
      samples: monsterCreationThreats.slice(0, 4).map((threat) => threat.id),
    },
    equipmentPurchase: {
      count: purchasableEntries.length,
      samples: purchasableEntries.slice(0, 4).map((entry) => entry.id ?? entry.name ?? "unknown"),
    },
  };
}

function systemProductionGaps(
  readiness: ReturnType<typeof systemProductionReadiness>,
  coverage: {
    supportsOrigins: boolean;
    supportsMonsterCreation: boolean;
    supportsEquipmentPurchase: boolean;
    supportsEncounterPlanning: boolean;
    supportsCompendium: boolean;
  },
  issues: string[],
) {
  if (readiness.productionReady) return [];
  return [
    ...readiness.reasons,
    ...issues,
    coverage.supportsOrigins ? undefined : "missing_origin_builder",
    coverage.supportsMonsterCreation ? undefined : "missing_monster_creation",
    coverage.supportsEquipmentPurchase ? undefined : "missing_equipment_purchase",
    coverage.supportsEncounterPlanning ? undefined : "missing_encounter_planning",
    coverage.supportsCompendium ? undefined : "missing_compendium_support",
  ].filter((gap): gap is string => Boolean(gap));
}

function systemProductionReadiness(
  systemId: string,
  activeCampaignCount: number,
  actorCount: number,
  itemCount: number,
) {
  const productionReady = systemId === DND_5E_SRD_SYSTEM_ID;
  const used = activeCampaignCount > 0 || actorCount > 0 || itemCount > 0;
  return {
    tier: productionReady ? "primary" : "demo",
    productionReady,
    actionRequired: !productionReady && used,
    reasons: productionReady || !used ? [] : ["non_primary_runtime_in_use"],
  };
}

function systemProductionReadinessSummary(
  systems: Array<{
    id: string;
    readiness: ReturnType<typeof systemProductionReadiness>;
    usage: { activeCampaignCount: number; actorCount: number; itemCount: number };
  }>,
) {
  const nonPrimaryInUse = systems.filter((system) => system.readiness.actionRequired);
  return {
    primarySystemId: DND_5E_SRD_SYSTEM_ID,
    productionReadySystemCount: systems.filter((system) => system.readiness.productionReady).length,
    demoSystemCount: systems.filter((system) => !system.readiness.productionReady).length,
    nonPrimaryActiveCampaignCount: nonPrimaryInUse.reduce(
      (total, system) => total + system.usage.activeCampaignCount,
      0,
    ),
    nonPrimaryActorCount: nonPrimaryInUse.reduce((total, system) => total + system.usage.actorCount, 0),
    nonPrimaryItemCount: nonPrimaryInUse.reduce((total, system) => total + system.usage.itemCount, 0),
    systemsNeedingProductionDepth: nonPrimaryInUse.map((system) => system.id),
    actionRequired: nonPrimaryInUse.length > 0,
  };
}

function systemProductionGapCounts(
  systems: Array<{
    id: string;
    name: string;
    productionGaps: string[];
    usage: { activeCampaignCount: number; actorCount: number; itemCount: number };
  }>,
) {
  const gapCounts = new Map<
    string,
    {
      code: string;
      count: number;
      systems: Array<{
        id: string;
        name: string;
        activeCampaignCount: number;
        actorCount: number;
        itemCount: number;
      }>;
    }
  >();
  for (const system of systems) {
    for (const gap of system.productionGaps) {
      const entry = gapCounts.get(gap) ?? { code: gap, count: 0, systems: [] };
      entry.count += 1;
      entry.systems.push({
        id: system.id,
        name: system.name,
        activeCampaignCount: system.usage.activeCampaignCount,
        actorCount: system.usage.actorCount,
        itemCount: system.usage.itemCount,
      });
      gapCounts.set(gap, entry);
    }
  }
  return [...gapCounts.values()]
    .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
    .slice(0, 8)
    .map((entry) => {
      const detail = systemProductionGapDetail(entry.code);
      return {
        ...entry,
        ...detail,
        systems: entry.systems
          .sort(
            (left, right) =>
              right.activeCampaignCount +
                right.actorCount +
                right.itemCount -
                (left.activeCampaignCount + left.actorCount + left.itemCount) ||
              left.name.localeCompare(right.name),
          )
          .slice(0, 4),
      };
    });
}

function systemProductionGapDetail(code: string): {
  severity: "warning" | "critical";
  message: string;
  remediation: string;
} {
  switch (code) {
    case "non_primary_runtime_in_use":
      return {
        severity: "critical",
        message: "A demo rules runtime is being used by live campaign data.",
        remediation:
          "Migrate the campaign or harden that runtime to primary-system depth before treating the deployment as Roll20-class.",
      };
    case "missing_origin_builder":
      return {
        severity: "warning",
        message: "The runtime does not expose guided character origin choices.",
        remediation: "Add background/species or equivalent origin catalogs and creation-time validation.",
      };
    case "missing_monster_creation":
      return {
        severity: "warning",
        message: "The runtime cannot create adversary actors from threat or bestiary entries.",
        remediation: "Add threat stat blocks plus actor creation and action quick-roll wiring.",
      };
    case "missing_equipment_purchase":
      return {
        severity: "warning",
        message: "The runtime lacks a first-class equipment purchase flow.",
        remediation:
          "Add priced compendium entries, currency mutation, inventory creation, and insufficient-funds checks.",
      };
    case "missing_encounter_planning":
      return {
        severity: "warning",
        message: "The runtime has no encounter-planning threat budget support.",
        remediation: "Add threat catalogs, party budget math, and optional encounter persistence.",
      };
    case "missing_compendium_support":
      return {
        severity: "warning",
        message: "The runtime lacks compendium-backed content.",
        remediation:
          "Add bounded compendium entries for actions, gear, conditions, and runtime-specific resources.",
      };
    default:
      return {
        severity: "warning",
        message: "The runtime has an unresolved manifest or content issue.",
        remediation:
          "Inspect the system manifest, schemas, templates, compendium entries, and encounter threats for this gap code.",
      };
  }
}

function systemPromotionBlockers(
  systems: Array<{
    id: string;
    name: string;
    readiness: ReturnType<typeof systemProductionReadiness>;
    usage: { activeCampaignCount: number; actorCount: number; itemCount: number };
    productionGaps: string[];
  }>,
) {
  return systems
    .filter((system) => !system.readiness.productionReady && system.productionGaps.length > 0)
    .map((system) => {
      const blockers = system.productionGaps.map((gap) => ({
        code: gap,
        ...systemProductionGapDetail(gap),
      }));
      return {
        systemId: system.id,
        name: system.name,
        activeCampaignCount: system.usage.activeCampaignCount,
        actorCount: system.usage.actorCount,
        itemCount: system.usage.itemCount,
        blockerCount: blockers.length,
        criticalBlockerCount: blockers.filter((blocker) => blocker.severity === "critical").length,
        blockers,
      };
    })
    .sort(
      (left, right) =>
        right.criticalBlockerCount - left.criticalBlockerCount ||
        right.activeCampaignCount +
          right.actorCount +
          right.itemCount -
          (left.activeCampaignCount + left.actorCount + left.itemCount) ||
        right.blockerCount - left.blockerCount ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 8);
}

function systemOperationsRemediationQueue(
  gapCounts: ReturnType<typeof systemProductionGapCounts>,
  activityOperations?: ReturnType<typeof systemActivityOperationsSummary>,
) {
  const remediations = gapCounts.map((gap) => ({
    code: gap.code,
    severity: gap.severity,
    action: gap.remediation,
    affectedCount: gap.count,
    message: gap.message,
    samples: gap.systems.map((system) => ({
      systemId: system.id,
      name: system.name,
      activeCampaignCount: system.activeCampaignCount,
      actorCount: system.actorCount,
      itemCount: system.itemCount,
    })),
  }));
  if (activityOperations && activityOperations.nonPrimaryActivityCount > 0) {
    remediations.push({
      code: "non_primary_runtime_recent_activity",
      severity: "critical",
      action:
        "Review recent demo-runtime rolls, rests, and advancement before promoting or migrating those campaigns.",
      affectedCount: activityOperations.nonPrimaryActivityCount,
      message: "A demo rules runtime is actively handling recent table operations.",
      samples: activityOperations.recentNonPrimaryActivity
        .slice(0, 4)
        .map((activity) => ({
          systemId: activity.systemId ?? "unknown",
          name: activity.systemName ?? activity.systemId ?? "Unknown system",
          activeCampaignCount: activity.campaignId ? 1 : 0,
          actorCount: activity.actorId ? 1 : 0,
          itemCount: 0,
          action: activity.action,
          actorId: activity.actorId,
          createdAt: activity.createdAt,
        })),
    });
  }
  return remediations
    .sort(
      (left, right) =>
        (right.severity === "critical" ? 2 : 1) - (left.severity === "critical" ? 2 : 1) ||
        right.affectedCount - left.affectedCount ||
        left.code.localeCompare(right.code),
    )
    .slice(0, 8);
}

function systemOperationsIssues(
  system: SystemManifest,
  templateCount: number,
  compendiumCount: number,
  threatCount: number,
): string[] {
  return [
    system.definition?.kind === "declarative-v1" || system.entrypoints.client
      ? undefined
      : "missing_client_entrypoint",
    system.definition?.kind === "declarative-v1" || system.entrypoints.server
      ? undefined
      : "missing_server_entrypoint",
    system.schemas.actor ? undefined : "missing_actor_schema",
    system.schemas.item ? undefined : "missing_item_schema",
    templateCount > 0 ? undefined : "missing_character_templates",
    compendiumCount > 0 ? undefined : "missing_compendium_entries",
    threatCount > 0 ? undefined : "missing_encounter_threats",
  ].filter((issue): issue is string => Boolean(issue));
}
