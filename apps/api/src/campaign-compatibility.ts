import { compendiumProvenanceFromValue } from "./campaign-compendium.js";
import { compendiumEntryForSystem } from "./system-catalog.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { createHash } from "node:crypto";
import {
  type Actor,
  type Item,
  type Campaign,
  type CampaignCompatibilityRepairCandidate,
  CURRENT_CAMPAIGN_ARCHIVE_VERSION,
  SUPPORTED_CAMPAIGN_ARCHIVE_VERSIONS,
  orderCampaignCompatibilityIssues,
  summarizeCampaignCompatibility,
  type CampaignCompatibilityIssue,
  type CampaignCompatibilityReport,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdCompendiumEntry,
  assessDnd5eSrdActorRepairs,
  assessDnd5eSrdItemRepairs,
  type Dnd5eSrdRepairAssessment,
  DND_5E_SRD_VERSION,
  DND_5E_SRD_ACTOR_SCHEMA_VERSION,
  DND_5E_SRD_ITEM_SCHEMA_VERSION,
  OPEN_TABLETOP_CORE_VERSION,
  dnd5eSrdCalculationExplanation,
  systemCoreCompatibility,
} from "@open-tabletop/system-sdk";
import { isBundledSystem, registeredSystems } from "./registries.js";
import type { StateStore } from "./store.js";
import { countBy, groupBy } from "./collection-counts.js";

export function buildCampaignCompatibilityReport(store: StateStore, campaign: Campaign): CampaignCompatibilityReport {
  const actors = store.state.actors.filter((actor) => actor.campaignId === campaign.id).sort((left, right) => left.id.localeCompare(right.id));
  const items = store.state.items.filter((item) => item.campaignId === campaign.id).sort((left, right) => left.id.localeCompare(right.id));
  const actorById = new Map(actors.map((actor) => [actor.id, actor]));
  const manifests = registeredSystems(store.state);
  const manifestById = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const referencedSystemIds = new Set<string>(
    [
      campaign.defaultSystemId,
      ...(campaign.systemBindings ?? []).map((binding) => binding.systemId),
      ...actors.map((actor) => actor.systemId),
      ...items.map((item) => item.systemId),
    ].filter(Boolean),
  );
  const issues: CampaignCompatibilityIssue[] = [];
  const occurrences = new Map<string, number>();
  const pushIssue = (issue: Omit<CampaignCompatibilityIssue, "id">, fieldId?: string) => {
    const digest = createHash("sha256")
      .update(JSON.stringify([issue.group, issue.code, issue.entityType, issue.entityId, fieldId, issue.detail]))
      .digest("hex")
      .slice(0, 12);
    // Multiple fields on one character can share an explanation. Even an
    // identical validation message must retain a distinct row in the report.
    const count = (occurrences.get(digest) ?? 0) + 1;
    occurrences.set(digest, count);
    issues.push({ id: `compat-${issue.group}-${digest}${count > 1 ? "-" + count : ""}`, ...issue });
  };
  const countValues = (values: string[]) =>
    countBy(
      values.sort((left, right) => left.localeCompare(right)),
      (value) => value,
    );
  const objectValue = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

  const actorsBySystem = groupBy(actors, (actor) => actor.systemId);
  const itemsBySystem = groupBy(items, (item) => item.systemId);
  const itemsByActor = groupBy(items, (item) => item.actorId);

  const systems = [...referencedSystemIds]
    .sort((left, right) => left.localeCompare(right))
    .map((systemId) => {
      const binding = campaign.systemBindings?.find((entry) => entry.systemId === systemId);
      const manifest = binding
        ? store.state.systemInstallations.find(
            (entry) => entry.manifest.id === binding.systemId && entry.manifest.version === binding.version && entry.checksum === binding.checksum,
          )?.manifest
        : manifestById.get(systemId);
      const compatibility = manifest
        ? systemCoreCompatibility(manifest.compatibleCore, OPEN_TABLETOP_CORE_VERSION)
        : { valid: false, satisfied: false };
      const systemActors = actorsBySystem.get(systemId) ?? [];
      const systemItems = itemsBySystem.get(systemId) ?? [];
      if (!manifest) {
        pushIssue({
          group: "system",
          severity: "blocking",
          code: "system.missing",
          title: "Referenced rules system is missing",
          detail: `Campaign records reference ${systemId}, but no registered system manifest is available.`,
          action: "Install a compatible data-model system package or restore the expected bundled system before using those records.",
          entityType: "system",
          entityId: systemId,
        });
      } else if (!compatibility.valid || !compatibility.satisfied) {
        pushIssue({
          group: "system",
          severity: "blocking",
          code: compatibility.valid ? "system.core_incompatible" : "system.core_range_invalid",
          title: "Rules system is incompatible with this core",
          detail: `${manifest.name} ${manifest.version} requires core ${manifest.compatibleCore}; this server is ${OPEN_TABLETOP_CORE_VERSION}.`,
          action: "Install a compatible system version. This report will not migrate or discard system data.",
          entityType: "system",
          entityId: systemId,
        });
      }
      return {
        systemId,
        ...(manifest ? { name: manifest.name, installedVersion: manifest.version, compatibleCore: manifest.compatibleCore } : {}),
        coreCompatible: compatibility.valid && compatibility.satisfied,
        bundled: isBundledSystem(systemId),
        default: campaign.defaultSystemId === systemId,
        actorCount: systemActors.length,
        itemCount: systemItems.length,
        actorRulesVersions: countValues(
          systemActors.map((actor) => binding?.version ?? normalizeNonEmptyString(actor.data.ruleset) ?? "unversioned"),
        ),
        itemContentVersions: countValues(
          systemItems.map((item) => normalizeNonEmptyString(objectValue(item.data.compendiumProvenance).contentVersion) ?? "unversioned"),
        ),
      };
    });

  for (const item of items) {
    if (!item.actorId) continue;
    const actor = actorById.get(item.actorId);
    if (!actor) {
      pushIssue({
        group: "reference",
        severity: "blocking",
        code: "reference.actor_missing",
        title: "Item references a missing actor",
        detail: `Item ${item.id} references actor ${item.actorId}, which is not present in this campaign.`,
        action: "Restore the referenced actor or explicitly reassign the item after review.",
        entityType: "item",
        entityId: item.id,
      });
    } else if (actor.systemId !== item.systemId) {
      pushIssue({
        group: "reference",
        severity: "blocking",
        code: "reference.system_mismatch",
        title: "Actor and item systems differ",
        detail: `Item ${item.id} uses ${item.systemId}, while its actor uses ${actor.systemId}.`,
        action: "Review the original source and correct the reference without dropping unknown fields.",
        entityType: "item",
        entityId: item.id,
      });
    }
  }

  const dndActors = actorsBySystem.get(DND_5E_SRD_SYSTEM_ID) ?? [];
  const dndItems = itemsBySystem.get(DND_5E_SRD_SYSTEM_ID) ?? [];
  const repairCandidates: CampaignCompatibilityRepairCandidate[] = [];
  let validReports = 0;
  let validationErrors = 0;
  let validationWarnings = 0;
  let manualIssues = 0;
  // Keep the summary and exact repair patches. Release each proposed sheet
  // before assessing the next actor or item in the campaign.
  function addAssessment({ validation: report, repairPreview }: Dnd5eSrdRepairAssessment<Actor | Item>) {
    if (report.valid) validReports += 1;
    manualIssues += repairPreview.manualIssues.length;
    for (const candidate of repairPreview.candidates) {
      repairCandidates.push({
        id: candidate.id,
        entityKind: candidate.entityKind,
        entityId: candidate.entityId,
        path: candidate.path,
        operation: candidate.operation,
        ...(candidate.before === undefined ? {} : { before: candidate.before }),
        after: candidate.after,
        issue: { severity: candidate.issue.severity, code: candidate.issue.code, message: candidate.issue.message },
        rationale: candidate.rationale,
        inverse: {
          operation: candidate.inverse.operation,
          path: candidate.inverse.path,
          ...(candidate.inverse.before === undefined ? {} : { before: candidate.inverse.before }),
          ...(candidate.inverse.after === undefined ? {} : { after: candidate.inverse.after }),
        },
      });
    }
    for (const validationIssue of report.issues) {
      if (validationIssue.severity === "error") validationErrors += 1;
      else validationWarnings += 1;
      pushIssue({
        group: "validation",
        severity: validationIssue.severity === "error" ? "blocking" : "warning",
        code: validationIssue.code,
        title: `D&D ${report.entityKind} validation ${validationIssue.severity}`,
        detail: `${validationIssue.path || "/"}: ${validationIssue.message}`,
        action:
          validationIssue.severity === "error"
            ? "Review this field before relying on automated D&D actions or previews."
            : "Review the preserved value; the report does not rewrite homebrew or legacy data.",
        entityType: report.entityKind,
        entityId: report.entityId,
      });
    }
  }

  for (const actor of dndActors) addAssessment(assessDnd5eSrdActorRepairs(actor));
  for (const item of dndItems) addAssessment(assessDnd5eSrdItemRepairs(item));

  const calculationFlags = { manualFields: 0, overrideFields: 0, unsupportedFields: 0, ambiguousFields: 0 };
  for (const actor of dndActors) {
    try {
      const explanation = dnd5eSrdCalculationExplanation(actor, itemsByActor.get(actor.id) ?? []);
      for (const field of explanation.fields) {
        if (field.flags.manual) calculationFlags.manualFields += 1;
        if (field.flags.override) calculationFlags.overrideFields += 1;
        if (field.flags.unsupported) calculationFlags.unsupportedFields += 1;
        if (field.flags.ambiguous) calculationFlags.ambiguousFields += 1;
        if (!field.flags.manual && !field.flags.override && !field.flags.unsupported && !field.flags.ambiguous) continue;
        const code = field.flags.unsupported
          ? "calculation.unsupported"
          : field.flags.manual
            ? "calculation.manual"
            : field.flags.override
              ? "calculation.override"
              : "calculation.ambiguous";
        pushIssue(
          {
            group: "manual",
            severity: "warning",
            code,
            title: `${field.label} needs review`,
            detail: field.flags.reasons.join(" ") || "The calculation carries a manual, override, unsupported, or ambiguous flag.",
            action: "Open the actor calculation explanation and review the ordered source terms. No value is changed by this report.",
            entityType: "actor",
            entityId: actor.id,
          },
          field.id,
        );
      }
    } catch {
      calculationFlags.unsupportedFields += 1;
      pushIssue({
        group: "manual",
        severity: "warning",
        code: "calculation.unavailable",
        title: "Calculation explanation is unavailable",
        detail: `Actor ${actor.id} could not be explained using the current D&D helper.`,
        action: "Review the actor validation issues and preserved legacy fields before using automated calculations.",
        entityType: "actor",
        entityId: actor.id,
      });
    }
  }

  const compendium = { trackedEntries: 0, currentEntries: 0, driftedEntries: 0, missingProvenance: 0, unknownEntries: 0 };
  const inspectCompendiumReference = (
    entityType: "item" | "condition",
    entityId: string,
    systemId: string,
    entryId: string,
    rawProvenance: unknown,
  ) => {
    compendium.trackedEntries += 1;
    const provenance = compendiumProvenanceFromValue(rawProvenance, systemId);
    if (!provenance) {
      compendium.missingProvenance += 1;
      pushIssue({
        group: "compendium",
        severity: "warning",
        code: "compendium.provenance_missing",
        title: "Compendium provenance is missing",
        detail: `${entityType} ${entityId} references ${entryId} without complete source/version/license provenance.`,
        action: "Review the source manually. Do not infer or overwrite provenance without evidence.",
        entityType,
        entityId,
      });
      return;
    }
    if (provenance.sourceKind === "user") {
      compendium.currentEntries += 1;
      return;
    }
    const current = isBundledSystem(systemId) ? compendiumEntryForSystem(systemId, entryId) : undefined;
    if (!current) {
      compendium.unknownEntries += 1;
      pushIssue({
        group: "compendium",
        severity: "warning",
        code: "compendium.entry_unknown",
        title: "Compendium source entry is unavailable",
        detail: `${entryId} from ${provenance.sourceName} ${provenance.contentVersion} is not present in the installed ${systemId} catalog.`,
        action: "Install the matching open-content system version or keep the preserved campaign copy for manual review.",
        entityType,
        entityId,
      });
      return;
    }
    if (current.provenance.contentVersion !== provenance.contentVersion) {
      compendium.driftedEntries += 1;
      pushIssue({
        group: "compendium",
        severity: "warning",
        code: "compendium.version_drift",
        title: "Compendium content version differs",
        detail: `${entryId} stores ${provenance.contentVersion}; the installed catalog provides ${current.provenance.contentVersion}.`,
        action: "Use the explicit compendium keep or replace flow after reviewing the versioned source.",
        entityType,
        entityId,
      });
      return;
    }
    compendium.currentEntries += 1;
  };
  for (const item of items) {
    const entryId = normalizeNonEmptyString(item.data.compendiumId);
    if (entryId) inspectCompendiumReference("item", item.id, item.systemId, entryId, item.data.compendiumProvenance);
  }
  for (const actor of dndActors) {
    const conditionProvenance = objectValue(actor.data.compendiumConditionProvenance);
    const conditionIds = Array.isArray(actor.data.conditions)
      ? actor.data.conditions.flatMap((condition) =>
          typeof condition === "string" ? [condition] : isRecord(condition) && typeof condition.id === "string" ? [condition.id] : [],
        )
      : [];
    for (const conditionId of [...new Set(conditionIds)].sort((left, right) => left.localeCompare(right))) {
      if (dnd5eSrdCompendiumEntry(conditionId)?.type === "condition") {
        inspectCompendiumReference("condition", `${actor.id}:${conditionId}`, actor.systemId, conditionId, conditionProvenance[conditionId]);
      }
    }
  }

  const orderedIssues = orderCampaignCompatibilityIssues(issues);
  const compatibleChecks =
    3 +
    systems.filter((system) => system.coreCompatible).length +
    validReports +
    compendium.currentEntries;
  const { status, ...summary } = summarizeCampaignCompatibility(orderedIssues, compatibleChecks);
  return {
    campaignId: campaign.id,
    readOnly: true,
    status,
    summary,
    platform: {
      coreVersion: OPEN_TABLETOP_CORE_VERSION,
      currentArchiveVersion: CURRENT_CAMPAIGN_ARCHIVE_VERSION,
      supportedArchiveVersions: [...SUPPORTED_CAMPAIGN_ARCHIVE_VERSIONS],
      dndRulesVersion: DND_5E_SRD_VERSION,
      dndActorSchemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
      dndItemSchemaVersion: DND_5E_SRD_ITEM_SCHEMA_VERSION,
    },
    systems,
    validation: {
      actorReports: dndActors.length,
      itemReports: dndItems.length,
      errors: validationErrors,
      warnings: validationWarnings,
      repairPreview: {
        automaticChanges: repairCandidates.length,
        manualIssues:
          manualIssues +
          calculationFlags.manualFields +
          calculationFlags.unsupportedFields +
          calculationFlags.ambiguousFields,
        note: "Read-only repair candidates require explicit confirmation and include exact inverse patches. Intent-sensitive and unknown/homebrew data is never rewritten.",
        candidates: repairCandidates,
      },
    },
    compendium,
    calculationFlags,
    issues: orderedIssues,
  };
}
