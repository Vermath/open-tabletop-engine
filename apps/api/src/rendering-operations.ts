import {
  type AuditLog, canonicalSceneLight, computeFogRevealPolygon, computeSceneLightPolygons, computeTokenVisionPolygons,
  lightZonesOrdered, nowIso, type Scene, type Token, tokenCenter as centerOfToken, type VisionPoint, type VisionPolygon,
  type Wall, wallBlocksVision,
} from "@open-tabletop/core";
import { lineSegmentsIntersect } from "./app-values.js";
import { countBy, topCountEntries } from "./collection-counts.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import { tokenVisionOuterRadius } from "./request-patches.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { exceedsSceneVisionBudget, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { lampFrames, visibleLamps } from "./token-lamp.js";

const RENDERING_MAX_POLYGON_VERTEX_BUDGET = 96;

const RENDERING_TOTAL_POLYGON_VERTEX_BUDGET = 512;

export function sceneRenderingDiagnostics(store: StateStore, scene: Scene) {
  const sceneTokens = store.state.tokens.filter((token) => token.sceneId === scene.id);
  const overBudget = exceedsSceneVisionBudget(scene.walls, scene.lights, sceneTokens, scene.id);
  const fogPolygons = scene.fog.map((region) => computeFogRevealPolygon(scene, region)).filter((polygon): polygon is VisionPolygon => Boolean(polygon));
  const carried = overBudget ? [] : lampFrames(scene, sceneTokens);
  const lightPolygons = overBudget ? [] : [...computeSceneLightPolygons(scene), ...visibleLamps(carried)];
  const tokenPolygons = overBudget ? [] : sceneTokens.filter((token) => token.visionEnabled && tokenVisionOuterRadius(token) > 0).flatMap((token) => computeTokenVisionPolygons(scene, token));
  const polygons = [...fogPolygons, ...lightPolygons, ...tokenPolygons];
  const complexity = sceneRenderingComplexity(polygons);
  const issues = overBudget
    ? [sceneRenderingIssue("scene_vision_budget_exceeded", "error", "scene", scene.id, new SceneVisionBudgetError().message)]
    : [...sceneRenderingDiagnosticIssues(scene, sceneTokens), ...sceneRenderingComplexityIssues(complexity)];
  const issueSeverityCounts = countBy(issues, (issue) => String(issue.severity ?? "unknown"));
  const issueCodeCounts = countBy(issues, (issue) => String(issue.code ?? "unknown"));
  const actionReasons = sceneRenderingActionReasons(issueSeverityCounts, complexity);
  const budget = sceneRenderingBudget(complexity);
  return {
    sceneId: scene.id,
    generatedAt: nowIso(),
    dimensions: { width: scene.width, height: scene.height, gridSize: scene.gridSize },
    counts: { fogRegionCount: scene.fog.length, revealFogRegionCount: scene.fog.filter((region) => (region.mode ?? "reveal") === "reveal" && !region.hidden).length, hideFogRegionCount: scene.fog.filter((region) => region.mode === "hide" && !region.hidden).length, wallCount: scene.walls.length, visionBlockingWallCount: scene.walls.filter(wallBlocksVision).length, terrainWallCount: scene.walls.filter((wall) => wall.kind === "terrain").length, degenerateWallCount: scene.walls.filter((wall) => Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) < 0.001).length, lightCount: scene.lights.length + carried.length, tokenVisionSourceCount: tokenPolygons.length, polygonCount: polygons.length, polygonVertexCount: complexity.polygonVertexCount, maxPolygonVertexCount: complexity.maxPolygonVertexCount, issueCount: issues.length },
    complexity,
    budget,
    issueSeverityCounts,
    issueCodeCounts,
    actionRequired: actionReasons.length > 0,
    actionReasons,
    issues,
  };
}

export function adminRenderingOperations(store: StateStore) {
  const diagnostics = store.state.scenes.map((scene) => {
    const campaign = store.state.campaigns.find((item) => item.id === scene.campaignId);
    const sceneDiagnostics = sceneRenderingDiagnostics(store, scene);
    return {
      sceneId: scene.id,
      sceneName: scene.name,
      campaignId: scene.campaignId,
      campaignName: campaign?.name ?? "Unknown campaign",
      counts: sceneDiagnostics.counts,
      complexity: sceneDiagnostics.complexity,
      budget: sceneDiagnostics.budget,
      issueSeverityCounts: sceneDiagnostics.issueSeverityCounts,
      issueCodes: sceneDiagnostics.issueCodeCounts,
      topIssueCodes: topCountEntries(sceneDiagnostics.issueCodeCounts, 5),
      topIssues: sceneDiagnostics.issues.slice(0, 5),
      issues: sceneDiagnostics.issues,
      featureCoverage: sceneRenderingFeatureCoverage(
        scene,
        store.state.tokens.filter((token) => token.sceneId === scene.id),
      ),
      actionRequired: sceneDiagnostics.actionRequired,
      actionReasons: sceneDiagnostics.actionReasons,
    };
  });
  const topIssues = diagnostics.flatMap((scene) => scene.issues.map((issue) => ({ sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, ...issue }))) as RenderingIssueSample[];
  const scenesRequiringAction = diagnostics.filter((scene) => scene.actionRequired);
  const issueCodeCounts = diagnostics.reduce<Record<string, number>>((totals, scene) => {
    for (const [code, count] of Object.entries(scene.issueCodes)) {
      totals[code] = (totals[code] ?? 0) + count;
    }
    return totals;
  }, {});
  const issueSeverityCounts = diagnostics.reduce<Record<string, number>>((totals, scene) => {
    for (const [severity, count] of Object.entries(scene.issueSeverityCounts)) {
      totals[severity] = (totals[severity] ?? 0) + count;
    }
    return totals;
  }, {});
  const actionReasons = [...new Set(scenesRequiringAction.flatMap((scene) => scene.actionReasons))];
  const authoringOperations = renderingAuthoringOperationsSummary(store);
  const failedAuthoringOperations = renderingFailedAuthoringOperationsSummary(store);
  const staleIssueOperations = renderingStaleIssueOperationsSummary(scenesRequiringAction, authoringOperations);
  const operationActionReasons = failedAuthoringOperations.actionRequired ? ["rendering_authoring_failures"] : [];
  const remediationQueue = renderingRemediationQueue(diagnostics, staleIssueOperations, failedAuthoringOperations);

  return {
    generatedAt: nowIso(),
    budget: aggregateRenderingBudget(diagnostics.map((scene) => scene.budget)),
    featureCoverage: renderingFeatureCoverageSummary(diagnostics),
    authoringOperations,
    failedAuthoringOperations,
    staleIssueOperations,
    totals: {
      sceneCount: store.state.scenes.length,
      campaignCount: new Set(store.state.scenes.map((scene) => scene.campaignId)).size,
      sceneActionRequiredCount: scenesRequiringAction.length,
      fogRegionCount: diagnostics.reduce((total, scene) => total + scene.counts.fogRegionCount, 0),
      wallCount: diagnostics.reduce((total, scene) => total + scene.counts.wallCount, 0),
      terrainWallCount: diagnostics.reduce((total, scene) => total + scene.counts.terrainWallCount, 0),
      degenerateWallCount: diagnostics.reduce((total, scene) => total + scene.counts.degenerateWallCount, 0),
      lightCount: diagnostics.reduce((total, scene) => total + scene.counts.lightCount, 0),
      tokenVisionSourceCount: diagnostics.reduce((total, scene) => total + scene.counts.tokenVisionSourceCount, 0),
      polygonVertexCount: diagnostics.reduce((total, scene) => total + scene.counts.polygonVertexCount, 0),
      maxPolygonVertexCount: diagnostics.reduce((max, scene) => Math.max(max, scene.counts.maxPolygonVertexCount), 0),
      issueCount: diagnostics.reduce((total, scene) => total + scene.counts.issueCount, 0),
    },
    issueSeverityCounts,
    issueCodeCounts,
    topIssues: topIssues.sort((left, right) => renderingIssueSeverityRank(right.severity) - renderingIssueSeverityRank(left.severity) || String(left.code).localeCompare(String(right.code)) || left.sceneName.localeCompare(right.sceneName)).slice(0, 20),
    actionRequired: actionReasons.length > 0 || operationActionReasons.length > 0,
    actionReasons: [...actionReasons, ...operationActionReasons],
    remediationQueue,
    scenesRequiringAction: scenesRequiringAction
      .slice()
      .sort((left, right) => right.counts.issueCount - left.counts.issueCount || right.counts.maxPolygonVertexCount - left.counts.maxPolygonVertexCount || left.sceneName.localeCompare(right.sceneName))
      .slice(0, 20),
    scenes: diagnostics
      .slice()
      .sort((left, right) => right.counts.issueCount - left.counts.issueCount || right.counts.polygonVertexCount - left.counts.polygonVertexCount || left.sceneName.localeCompare(right.sceneName))
      .slice(0, 50),
  };
}

function renderingAuthoringOperationsSummary(store: StateStore) {
  const authoringActions = new Set(["scene.fog.create", "scene.fog.update", "scene.fog.delete", "scene.fog.undo", "scene.fogPreset.apply", "scene.wall.create", "scene.wall.update", "scene.wall.delete", "scene.light.create", "scene.light.update", "scene.light.delete"]);
  const logs = store.state.auditLogs.filter((log) => authoringActions.has(log.action)).sort(sortTimestampsDesc);
  const events = logs.map((log) => {
    const before = isRecord(log.before) ? log.before : {};
    const after = isRecord(log.after) ? log.after : {};
    const sceneId = stringFromRecord(after, "sceneId") ?? stringFromRecord(before, "sceneId");
    const scene = sceneId ? store.state.scenes.find((item) => item.id === sceneId) : undefined;
    const campaign = scene ? store.state.campaigns.find((item) => item.id === scene.campaignId) : undefined;
    return { id: log.id, action: log.action, targetType: log.targetType, targetId: log.targetId, sceneId, sceneName: scene?.name, campaignId: log.campaignId ?? scene?.campaignId, campaignName: campaign?.name, actorUserId: log.actorUserId, createdAt: log.createdAt };
  });
  const byScene = new Map<string, { sceneId: string; sceneName?: string; campaignId?: string; campaignName?: string; count: number; lastAuthoredAt?: string; actionCounts: Record<string, number> }>();
  for (const event of events) {
    const sceneId = event.sceneId ?? "unknown";
    const entry = byScene.get(sceneId) ?? { sceneId, sceneName: event.sceneName, campaignId: event.campaignId, campaignName: event.campaignName, count: 0, lastAuthoredAt: event.createdAt, actionCounts: {} };
    entry.count += 1;
    entry.lastAuthoredAt = entry.lastAuthoredAt && sortTimestampsDesc({ createdAt: entry.lastAuthoredAt }, { createdAt: event.createdAt }) <= 0 ? entry.lastAuthoredAt : event.createdAt;
    entry.actionCounts[event.action] = (entry.actionCounts[event.action] ?? 0) + 1;
    byScene.set(sceneId, entry);
  }
  return {
    totalCount: events.length,
    fogOperationCount: events.filter((event) => event.action.startsWith("scene.fog")).length,
    wallOperationCount: events.filter((event) => event.action.startsWith("scene.wall")).length,
    lightOperationCount: events.filter((event) => event.action.startsWith("scene.light")).length,
    sceneCount: byScene.size,
    actionCounts: countBy(events, (event) => event.action),
    targetTypeCounts: countBy(events, (event) => event.targetType ?? "unknown"),
    actorUserCounts: countBy(
      events.filter((event) => event.actorUserId),
      (event) => event.actorUserId ?? "unknown",
    ),
    recent: events.slice(0, 10),
    scenes: [...byScene.values()].sort((left, right) => right.count - left.count || String(right.lastAuthoredAt ?? "").localeCompare(String(left.lastAuthoredAt ?? "")) || String(left.sceneName ?? left.sceneId).localeCompare(String(right.sceneName ?? right.sceneId))).slice(0, 10),
  };
}

function renderingFailedAuthoringOperationsSummary(store: StateStore) {
  const logs = store.state.auditLogs.filter((log) => log.action === "scene.renderingAuthoring.failed").sort(sortTimestampsDesc);
  const failures = logs.map((log) => {
    const after = isRecord(log.after) ? log.after : {};
    const sceneId = stringFromRecord(after, "sceneId");
    const scene = sceneId ? store.state.scenes.find((item) => item.id === sceneId) : undefined;
    const campaign = scene ? store.state.campaigns.find((item) => item.id === scene.campaignId) : undefined;
    return { id: log.id, attemptedAction: stringFromRecord(after, "attemptedAction") ?? "unknown", targetType: stringFromRecord(after, "targetType") ?? log.targetType, targetId: stringFromRecord(after, "targetId") ?? log.targetId, sceneId, sceneName: scene?.name, campaignId: log.campaignId ?? scene?.campaignId, campaignName: campaign?.name, actorUserId: log.actorUserId, reason: stringFromRecord(after, "reason") ?? "unknown", message: stringFromRecord(after, "message") ?? "Rendering authoring request failed validation", createdAt: log.createdAt };
  });
  return { actionRequired: failures.length > 0, failureCount: failures.length, byAction: countBy(failures, (failure) => failure.attemptedAction), byReason: countBy(failures, (failure) => failure.reason), byTargetType: countBy(failures, (failure) => failure.targetType ?? "unknown"), recentFailures: failures.slice(0, 10) };
}

function renderingStaleIssueOperationsSummary(scenesRequiringAction: Array<{ sceneId: string; sceneName: string; campaignId: string; campaignName: string; counts: { issueCount: number }; actionReasons: string[]; topIssueCodes: Array<{ code: string; count: number }>; topIssues: Array<Record<string, unknown>> }>, authoringOperations: ReturnType<typeof renderingAuthoringOperationsSummary>) {
  const authorshipByScene = new Map(authoringOperations.scenes.map((scene) => [scene.sceneId, scene]));
  const staleScenes = scenesRequiringAction
    .map((scene) => {
      const authoring = authorshipByScene.get(scene.sceneId);
      return { sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, issueCount: scene.counts.issueCount, actionReasons: scene.actionReasons, topIssueCodes: scene.topIssueCodes, topIssue: scene.topIssues[0], lastAuthoredAt: authoring?.lastAuthoredAt, authoringCount: authoring?.count ?? 0 };
    })
    .filter((scene) => scene.authoringCount === 0)
    .sort((left, right) => right.issueCount - left.issueCount || left.sceneName.localeCompare(right.sceneName));
  return { sceneCount: staleScenes.length, issueCount: staleScenes.reduce((total, scene) => total + scene.issueCount, 0), actionRequired: staleScenes.length > 0, scenes: staleScenes.slice(0, 10) };
}

function sceneRenderingFeatureCoverage(scene: Scene, sceneTokens: Token[]) {
  const polygonFogCount = scene.fog.filter((region) => region.shape === "polygon" && (region.points?.length ?? 0) >= 3).length;
  const smoothFogCount = scene.fog.filter((region) => region.shape === "polygon" && (region.points?.length ?? 0) > 8).length;
  const terrainWallCount = scene.walls.filter((wall) => wall.kind === "terrain").length;
  const coloredLightCount = scene.lights.filter((light) => light.color.trim().toLowerCase() !== "#facc15").length;
  const dimmedLightCount = scene.lights.filter((light) => light.intensity !== undefined && light.intensity !== 0.28).length;
  const dualZoneLightCount = scene.lights.filter((light) => light.brightRadius !== undefined && (light.dimRadius ?? light.radius) > light.brightRadius).length;
  const dualZoneTokenVisionCount = sceneTokens.filter((token) => token.brightVisionRadius !== undefined && (token.dimVisionRadius ?? token.visionRadius) > token.brightVisionRadius).length;
  return { polygonFogCount, smoothFogCount, terrainWallCount, coloredLightCount, dimmedLightCount, dualZoneLightCount, dualZoneTokenVisionCount };
}

function renderingFeatureCoverageSummary(diagnostics: Array<{ sceneId: string; sceneName: string; campaignId: string; campaignName: string; counts: { tokenVisionSourceCount: number }; featureCoverage: ReturnType<typeof sceneRenderingFeatureCoverage> }>) {
  const sceneCount = diagnostics.length;
  const scenesWithPolygonFog = diagnostics.filter((scene) => scene.featureCoverage.polygonFogCount > 0);
  const scenesWithSmoothFog = diagnostics.filter((scene) => scene.featureCoverage.smoothFogCount > 0);
  const scenesWithTerrainWalls = diagnostics.filter((scene) => scene.featureCoverage.terrainWallCount > 0);
  const scenesWithColoredLights = diagnostics.filter((scene) => scene.featureCoverage.coloredLightCount > 0);
  const scenesWithDimmedLights = diagnostics.filter((scene) => scene.featureCoverage.dimmedLightCount > 0);
  const scenesWithDualZoneLights = diagnostics.filter((scene) => scene.featureCoverage.dualZoneLightCount > 0);
  const scenesWithTokenVision = diagnostics.filter((scene) => scene.counts.tokenVisionSourceCount > 0);
  const scenesWithDualZoneTokenVision = diagnostics.filter((scene) => scene.featureCoverage.dualZoneTokenVisionCount > 0);
  const samples = (scenes: typeof diagnostics) =>
    scenes
      .slice()
      .sort((left, right) => renderingFeatureCoverageWeight(right) - renderingFeatureCoverageWeight(left) || left.sceneName.localeCompare(right.sceneName))
      .slice(0, 5)
      .map((scene) => ({ sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, polygonFogCount: scene.featureCoverage.polygonFogCount, smoothFogCount: scene.featureCoverage.smoothFogCount, terrainWallCount: scene.featureCoverage.terrainWallCount, coloredLightCount: scene.featureCoverage.coloredLightCount, dimmedLightCount: scene.featureCoverage.dimmedLightCount, dualZoneLightCount: scene.featureCoverage.dualZoneLightCount, dualZoneTokenVisionCount: scene.featureCoverage.dualZoneTokenVisionCount, tokenVisionSourceCount: scene.counts.tokenVisionSourceCount }));
  const requiredFeatures = [
    { code: "polygon_fog", label: "Polygon fog", sceneCount: scenesWithPolygonFog.length, coverageRate: ratio(scenesWithPolygonFog.length, sceneCount), samples: samples(scenesWithPolygonFog) },
    { code: "smooth_fog", label: "Smoothed fog", sceneCount: scenesWithSmoothFog.length, coverageRate: ratio(scenesWithSmoothFog.length, sceneCount), samples: samples(scenesWithSmoothFog) },
    { code: "terrain_walls", label: "Terrain walls", sceneCount: scenesWithTerrainWalls.length, coverageRate: ratio(scenesWithTerrainWalls.length, sceneCount), samples: samples(scenesWithTerrainWalls) },
    { code: "colored_lights", label: "Colored lights", sceneCount: scenesWithColoredLights.length, coverageRate: ratio(scenesWithColoredLights.length, sceneCount), samples: samples(scenesWithColoredLights) },
    { code: "dimmed_lights", label: "Dimmed lights", sceneCount: scenesWithDimmedLights.length, coverageRate: ratio(scenesWithDimmedLights.length, sceneCount), samples: samples(scenesWithDimmedLights) },
    { code: "dual_zone_lights", label: "Bright/dim lights", sceneCount: scenesWithDualZoneLights.length, coverageRate: ratio(scenesWithDualZoneLights.length, sceneCount), samples: samples(scenesWithDualZoneLights) },
    { code: "token_vision", label: "Token vision", sceneCount: scenesWithTokenVision.length, coverageRate: ratio(scenesWithTokenVision.length, sceneCount), samples: samples(scenesWithTokenVision) },
    { code: "dual_zone_token_vision", label: "Bright/dim token vision", sceneCount: scenesWithDualZoneTokenVision.length, coverageRate: ratio(scenesWithDualZoneTokenVision.length, sceneCount), samples: samples(scenesWithDualZoneTokenVision) },
  ].map((feature) => ({ ...feature, present: feature.sceneCount > 0 }));
  return {
    sceneCount,
    scenesWithPolygonFogCount: scenesWithPolygonFog.length,
    scenesWithSmoothFogCount: scenesWithSmoothFog.length,
    scenesWithTerrainWallsCount: scenesWithTerrainWalls.length,
    scenesWithColoredLightsCount: scenesWithColoredLights.length,
    scenesWithDimmedLightsCount: scenesWithDimmedLights.length,
    scenesWithDualZoneLightsCount: scenesWithDualZoneLights.length,
    scenesWithTokenVisionCount: scenesWithTokenVision.length,
    scenesWithDualZoneTokenVisionCount: scenesWithDualZoneTokenVision.length,
    polygonFogCoverageRate: ratio(scenesWithPolygonFog.length, sceneCount),
    smoothFogCoverageRate: ratio(scenesWithSmoothFog.length, sceneCount),
    terrainWallCoverageRate: ratio(scenesWithTerrainWalls.length, sceneCount),
    coloredLightCoverageRate: ratio(scenesWithColoredLights.length, sceneCount),
    dimmedLightCoverageRate: ratio(scenesWithDimmedLights.length, sceneCount),
    dualZoneLightCoverageRate: ratio(scenesWithDualZoneLights.length, sceneCount),
    tokenVisionCoverageRate: ratio(scenesWithTokenVision.length, sceneCount),
    dualZoneTokenVisionCoverageRate: ratio(scenesWithDualZoneTokenVision.length, sceneCount),
    productionFeatureSceneCount: diagnostics.filter((scene) => scene.featureCoverage.polygonFogCount > 0 || scene.featureCoverage.smoothFogCount > 0 || scene.featureCoverage.terrainWallCount > 0 || scene.featureCoverage.coloredLightCount > 0 || scene.featureCoverage.dimmedLightCount > 0 || scene.featureCoverage.dualZoneLightCount > 0 || scene.featureCoverage.dualZoneTokenVisionCount > 0 || scene.counts.tokenVisionSourceCount > 0).length,
    requiredFeatures,
    missingRequiredFeatureCodes: requiredFeatures.filter((feature) => !feature.present).map((feature) => feature.code),
    complete: requiredFeatures.every((feature) => feature.present),
    samples: { polygonFog: samples(scenesWithPolygonFog), smoothFog: samples(scenesWithSmoothFog), terrainWalls: samples(scenesWithTerrainWalls), coloredLights: samples(scenesWithColoredLights), dimmedLights: samples(scenesWithDimmedLights), dualZoneLights: samples(scenesWithDualZoneLights), dualZoneTokenVision: samples(scenesWithDualZoneTokenVision), tokenVision: samples(scenesWithTokenVision) },
  };
}

function renderingFeatureCoverageWeight(scene: { counts: { tokenVisionSourceCount: number }; featureCoverage: ReturnType<typeof sceneRenderingFeatureCoverage> }) {
  return scene.featureCoverage.polygonFogCount + scene.featureCoverage.smoothFogCount + scene.featureCoverage.terrainWallCount + scene.featureCoverage.coloredLightCount + scene.featureCoverage.dimmedLightCount + scene.featureCoverage.dualZoneLightCount + scene.featureCoverage.dualZoneTokenVisionCount + scene.counts.tokenVisionSourceCount;
}

interface RenderingOperationsSceneDiagnostics {
  sceneId: string;
  sceneName: string;
  campaignId: string;
  campaignName: string;
  counts: { issueCount: number; polygonVertexCount: number; maxPolygonVertexCount: number };
  budget: ReturnType<typeof sceneRenderingBudget>;
  issues: Array<Record<string, unknown>>;
}

interface RenderingIssueSample {
  sceneId: string;
  sceneName: string;
  campaignId: string;
  campaignName: string;
  code: string;
  severity: "warning" | "error";
  targetType: string;
  targetId: string;
  message: string;
  details?: Record<string, unknown>;
}

function renderingRemediationQueue(diagnostics: RenderingOperationsSceneDiagnostics[], staleIssueOperations?: ReturnType<typeof renderingStaleIssueOperationsSummary>, failedAuthoringOperations?: ReturnType<typeof renderingFailedAuthoringOperationsSummary>) {
  const remediations = new Map<string, { code: string; severity: "warning" | "error"; action: string; affectedSceneCount: number; issueCount: number; sampleScenes: Array<{ sceneId: string; sceneName: string; campaignId: string; campaignName: string; issueCount: number; topTarget?: { targetType: string; targetId: string }; topIssue?: { code: string; severity: string; message: string; details?: Record<string, unknown> } }> }>();

  for (const scene of diagnostics) {
    const sceneRemediations = new Set<string>();
    const sceneIssuesByCode = countBy(scene.issues, (issue) => String(issue.code ?? "unknown"));
    for (const [code, issueCount] of Object.entries(sceneIssuesByCode)) {
      const issueSample = scene.issues.find((issue) => issue.code === code);
      const remediation = renderingRemediationForCode(code, issueSample?.severity);
      const existing = remediations.get(remediation.code) ?? { code: remediation.code, severity: remediation.severity, action: remediation.action, affectedSceneCount: 0, issueCount: 0, sampleScenes: [] };
      if (!sceneRemediations.has(remediation.code)) {
        existing.affectedSceneCount += 1;
        sceneRemediations.add(remediation.code);
      }
      existing.issueCount += issueCount;
      existing.severity = renderingIssueSeverityRank(remediation.severity) > renderingIssueSeverityRank(existing.severity) ? remediation.severity : existing.severity;
      if (existing.sampleScenes.length < 5) {
        existing.sampleScenes.push({ sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, issueCount, topTarget: issueSample ? { targetType: String(issueSample.targetType ?? "unknown"), targetId: String(issueSample.targetId ?? "unknown") } : undefined, topIssue: issueSample ? { code: String(issueSample.code ?? "unknown"), severity: String(issueSample.severity ?? "unknown"), message: String(issueSample.message ?? ""), details: renderingIssueDetails(issueSample) } : undefined });
      }
      remediations.set(remediation.code, existing);
    }

    if (scene.budget.maxPolygonExceeded || scene.budget.totalPolygonExceeded) {
      const key = "reduce_vision_geometry";
      const existing = remediations.get(key) ?? { code: key, severity: "warning" as const, action: "Reduce generated vision geometry by simplifying large fog polygons, lights, or token vision sources", affectedSceneCount: 0, issueCount: 0, sampleScenes: [] };
      if (!sceneRemediations.has(key)) {
        existing.affectedSceneCount += 1;
        sceneRemediations.add(key);
      }
      existing.issueCount += Number(scene.budget.maxPolygonExceeded) + Number(scene.budget.totalPolygonExceeded);
      if (existing.sampleScenes.length < 5) {
        existing.sampleScenes.push({ sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, issueCount: scene.counts.issueCount, topTarget: { targetType: "scene", targetId: "rendering" }, topIssue: scene.budget.maxPolygonExceeded ? { code: "large_vision_polygon", severity: "warning", message: "Scene generated vision geometry exceeds the per-polygon vertex budget.", details: { maxPolygonVertexCount: scene.budget.maxPolygonVertexCount, maxPolygonVertexBudget: scene.budget.maxPolygonVertexBudget } } : { code: "high_vision_vertex_count", severity: "warning", message: "Scene generated vision geometry exceeds the total vertex budget.", details: { polygonVertexCount: scene.budget.polygonVertexCount, totalPolygonVertexBudget: scene.budget.totalPolygonVertexBudget } } });
      }
      remediations.set(key, existing);
    }
  }

  if (staleIssueOperations && staleIssueOperations.sceneCount > 0) {
    remediations.set("triage_stale_rendering_issues", { code: "triage_stale_rendering_issues", severity: "error", action: "Triage rendering issue scenes that have no recent fog, wall, or light authoring activity.", affectedSceneCount: staleIssueOperations.sceneCount, issueCount: staleIssueOperations.issueCount, sampleScenes: staleIssueOperations.scenes.slice(0, 5).map((scene) => ({ sceneId: scene.sceneId, sceneName: scene.sceneName, campaignId: scene.campaignId, campaignName: scene.campaignName, issueCount: scene.issueCount, topTarget: scene.topIssue ? { targetType: String(scene.topIssue.targetType ?? "unknown"), targetId: String(scene.topIssue.targetId ?? "unknown") } : undefined, topIssue: scene.topIssue ? { code: String(scene.topIssue.code ?? "unknown"), severity: String(scene.topIssue.severity ?? "unknown"), message: String(scene.topIssue.message ?? ""), details: renderingIssueDetails(scene.topIssue) } : undefined })) });
  }
  if (failedAuthoringOperations && failedAuthoringOperations.failureCount > 0) {
    remediations.set("review_rendering_authoring_failures", {
      code: "review_rendering_authoring_failures",
      severity: "warning",
      action: "Review failed fog, wall, and light authoring attempts so invalid rendering tools or workflows can be corrected.",
      affectedSceneCount: new Set(failedAuthoringOperations.recentFailures.map((failure) => failure.sceneId).filter(Boolean)).size,
      issueCount: failedAuthoringOperations.failureCount,
      sampleScenes: failedAuthoringOperations.recentFailures.slice(0, 5).map((failure) => ({ sceneId: failure.sceneId ?? "unknown", sceneName: failure.sceneName ?? "Unknown scene", campaignId: failure.campaignId ?? "unknown", campaignName: failure.campaignName ?? "Unknown campaign", issueCount: 1, topTarget: { targetType: failure.targetType ?? "unknown", targetId: failure.targetId ?? failure.attemptedAction }, topIssue: { code: failure.reason, severity: "warning", message: failure.message, details: { attemptedAction: failure.attemptedAction, createdAt: failure.createdAt } } })),
    });
  }

  return [...remediations.values()].sort((left, right) => renderingIssueSeverityRank(right.severity) - renderingIssueSeverityRank(left.severity) || right.issueCount - left.issueCount || left.code.localeCompare(right.code)).slice(0, 8);
}

function renderingIssueDetails(issue: Record<string, unknown>): Record<string, unknown> | undefined {
  const omitted = new Set(["code", "severity", "targetType", "targetId", "message"]);
  const details = Object.fromEntries(Object.entries(issue).filter(([key]) => !omitted.has(key)));
  return Object.keys(details).length > 0 ? details : undefined;
}

function renderingRemediationForCode(code: string, severity: unknown): { code: string; severity: "warning" | "error"; action: string } {
  const normalizedSeverity = severity === "error" ? "error" : "warning";
  if (code.startsWith("invalid_fog") || code === "fog_polygon_too_small") {
    return { code: "repair_invalid_fog", severity: normalizedSeverity, action: "Repair invalid fog regions so reveal and hide masks generate stable polygons" };
  }
  if (code.startsWith("fog_")) {
    return { code: "review_fog_bounds", severity: normalizedSeverity, action: "Move fog origins and polygon points back inside scene bounds" };
  }
  if (code === "zero_length_wall" || code === "duplicate_wall_segment") {
    return { code: "dedupe_wall_geometry", severity: normalizedSeverity, action: "Remove duplicate or zero-length wall segments before they inflate vision work" };
  }
  if (code === "crossing_wall_segments") {
    return { code: "review_wall_intersections", severity: normalizedSeverity, action: "Review crossing vision-blocking wall segments so line-of-sight blockers are intentional and easy to debug" };
  }
  if (code.startsWith("wall_")) {
    return { code: "repair_wall_bounds", severity: normalizedSeverity, action: "Move wall endpoints inside scene bounds and keep blockers finite" };
  }
  if (code.startsWith("invalid_light") || code === "duplicate_light_source") {
    return { code: "repair_light_sources", severity: normalizedSeverity, action: "Fix light radius, color, intensity, and duplicate light sources" };
  }
  if (code.startsWith("light_")) {
    return { code: "review_light_bounds", severity: normalizedSeverity, action: "Move light origins inside scene bounds" };
  }
  if (code.startsWith("invalid_token") || code.startsWith("token_")) {
    return { code: "repair_token_vision", severity: normalizedSeverity, action: "Fix token vision radii and origins before players rely on line of sight" };
  }
  if (code === "large_vision_polygon" || code === "high_vision_vertex_count") {
    return { code: "reduce_vision_geometry", severity: normalizedSeverity, action: "Reduce generated vision geometry by simplifying large fog polygons, lights, or token vision sources" };
  }
  return { code: "review_rendering_issue", severity: normalizedSeverity, action: "Review rendering diagnostics for affected scenes" };
}

function renderingIssueSeverityRank(severity: unknown): number {
  if (severity === "error") return 2;
  if (severity === "warning") return 1;
  return 0;
}

function sceneRenderingComplexity(polygons: VisionPolygon[]) {
  return { polygonCount: polygons.length, polygonVertexCount: polygons.reduce((total, polygon) => total + polygon.points.length, 0), maxPolygonVertexCount: polygons.reduce((max, polygon) => Math.max(max, polygon.points.length), 0), sourceCounts: countBy(polygons, (polygon) => polygon.source) };
}

function sceneRenderingComplexityIssues(complexity: ReturnType<typeof sceneRenderingComplexity>): Array<Record<string, unknown>> {
  const issues: Array<Record<string, unknown>> = [];
  if (complexity.maxPolygonVertexCount > RENDERING_MAX_POLYGON_VERTEX_BUDGET) {
    issues.push(sceneRenderingIssue("large_vision_polygon", "warning", "scene", "rendering", "A generated vision polygon exceeds the recommended vertex budget", { maxPolygonVertexCount: complexity.maxPolygonVertexCount, maxPolygonVertexBudget: RENDERING_MAX_POLYGON_VERTEX_BUDGET }));
  }
  if (complexity.polygonVertexCount > RENDERING_TOTAL_POLYGON_VERTEX_BUDGET) {
    issues.push(sceneRenderingIssue("high_vision_vertex_count", "warning", "scene", "rendering", "Generated vision geometry exceeds the recommended total vertex budget", { polygonVertexCount: complexity.polygonVertexCount, totalPolygonVertexBudget: RENDERING_TOTAL_POLYGON_VERTEX_BUDGET }));
  }
  return issues;
}

function sceneRenderingActionReasons(issueSeverityCounts: Record<string, number>, complexity: ReturnType<typeof sceneRenderingComplexity>) {
  return [(issueSeverityCounts.error ?? 0) > 0 ? "rendering_errors" : undefined, complexity.maxPolygonVertexCount > RENDERING_MAX_POLYGON_VERTEX_BUDGET ? "large_vision_polygon" : undefined, complexity.polygonVertexCount > RENDERING_TOTAL_POLYGON_VERTEX_BUDGET ? "high_vision_vertex_count" : undefined].filter((reason): reason is string => Boolean(reason));
}

function sceneRenderingBudget(complexity: ReturnType<typeof sceneRenderingComplexity>) {
  return { maxPolygonVertexBudget: RENDERING_MAX_POLYGON_VERTEX_BUDGET, totalPolygonVertexBudget: RENDERING_TOTAL_POLYGON_VERTEX_BUDGET, maxPolygonVertexCount: complexity.maxPolygonVertexCount, polygonVertexCount: complexity.polygonVertexCount, maxPolygonUsageRatio: ratio(complexity.maxPolygonVertexCount, RENDERING_MAX_POLYGON_VERTEX_BUDGET), totalPolygonUsageRatio: ratio(complexity.polygonVertexCount, RENDERING_TOTAL_POLYGON_VERTEX_BUDGET), maxPolygonExceeded: complexity.maxPolygonVertexCount > RENDERING_MAX_POLYGON_VERTEX_BUDGET, totalPolygonExceeded: complexity.polygonVertexCount > RENDERING_TOTAL_POLYGON_VERTEX_BUDGET };
}

function aggregateRenderingBudget(budgets: Array<ReturnType<typeof sceneRenderingBudget>>) {
  const maxPolygonVertexCount = budgets.reduce((max, budget) => Math.max(max, budget.maxPolygonVertexCount), 0);
  const polygonVertexCount = budgets.reduce((total, budget) => total + budget.polygonVertexCount, 0);
  const scenesExceedingMaxPolygonBudget = budgets.filter((budget) => budget.maxPolygonExceeded).length;
  const scenesExceedingTotalPolygonBudget = budgets.filter((budget) => budget.totalPolygonExceeded).length;
  return { maxPolygonVertexBudget: RENDERING_MAX_POLYGON_VERTEX_BUDGET, totalPolygonVertexBudget: RENDERING_TOTAL_POLYGON_VERTEX_BUDGET, maxPolygonVertexCount, polygonVertexCount, maxPolygonUsageRatio: ratio(maxPolygonVertexCount, RENDERING_MAX_POLYGON_VERTEX_BUDGET), totalPolygonUsageRatio: ratio(polygonVertexCount, RENDERING_TOTAL_POLYGON_VERTEX_BUDGET), maxPolygonExceeded: scenesExceedingMaxPolygonBudget > 0, totalPolygonExceeded: scenesExceedingTotalPolygonBudget > 0, scenesExceedingMaxPolygonBudget, scenesExceedingTotalPolygonBudget };
}

function sceneRenderingDiagnosticIssues(scene: Scene, sceneTokens: Token[]): Array<Record<string, unknown>> {
  const issues: Array<Record<string, unknown>> = [];
  for (const region of scene.fog) {
    if (region.radius <= 0) {
      issues.push(sceneRenderingIssue("invalid_fog_radius", "error", "fog", region.id, "Fog radius must be greater than zero"));
    }
    if (!pointWithinScene(scene, { x: region.x, y: region.y })) {
      issues.push(sceneRenderingIssue("fog_origin_out_of_bounds", "warning", "fog", region.id, "Fog origin is outside the scene bounds"));
    }
    if ((region.shape === "polygon" || region.points) && (region.points?.length ?? 0) < 3) {
      issues.push(sceneRenderingIssue("fog_polygon_too_small", "error", "fog", region.id, "Polygon fog regions need at least three points"));
    }
    for (const point of region.points ?? []) {
      if (!pointWithinScene(scene, point)) {
        issues.push(sceneRenderingIssue("fog_point_out_of_bounds", "warning", "fog", region.id, "Fog polygon point is outside the scene bounds", { point }));
      }
    }
  }
  for (const wall of scene.walls) {
    const start = { x: wall.x1, y: wall.y1 };
    const end = { x: wall.x2, y: wall.y2 };
    if (Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) < 0.001) {
      issues.push(sceneRenderingIssue("zero_length_wall", "error", "wall", wall.id, "Wall endpoints must not be identical"));
    }
    if (!pointWithinScene(scene, start) || !pointWithinScene(scene, end)) {
      issues.push(sceneRenderingIssue("wall_out_of_bounds", "warning", "wall", wall.id, "Wall endpoint is outside the scene bounds"));
    }
  }
  const seenWallSegments = new Map<string, Wall>();
  const finiteVisionWalls = scene.walls.filter((wall) => wallBlocksVision(wall) && Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) >= 0.001);
  for (let leftIndex = 0; leftIndex < finiteVisionWalls.length; leftIndex += 1) {
    const left = finiteVisionWalls[leftIndex]!;
    for (let rightIndex = leftIndex + 1; rightIndex < finiteVisionWalls.length; rightIndex += 1) {
      const right = finiteVisionWalls[rightIndex]!;
      if (wallsShareEndpoint(left, right)) continue;
      if (lineSegmentsIntersect({ x: left.x1, y: left.y1 }, { x: left.x2, y: left.y2 }, { x: right.x1, y: right.y1 }, { x: right.x2, y: right.y2 })) {
        issues.push(sceneRenderingIssue("crossing_wall_segments", "warning", "wall", right.id, "Vision-blocking wall crosses another wall segment away from endpoints", { intersectsWith: left.id }));
      }
    }
  }
  for (const wall of scene.walls) {
    const segmentKey = wallSegmentDiagnosticKey(wall);
    const duplicate = seenWallSegments.get(segmentKey);
    if (duplicate) {
      issues.push(sceneRenderingIssue("duplicate_wall_segment", "warning", "wall", wall.id, "Wall duplicates another wall segment and may create redundant vision blockers", { duplicateOf: duplicate.id }));
    } else {
      seenWallSegments.set(segmentKey, wall);
    }
  }
  for (const source of scene.lights) {
    const light = canonicalSceneLight(source);
    if (light.radius <= 0) {
      issues.push(sceneRenderingIssue("invalid_light_radius", "error", "light", light.id, "Light radius must be greater than zero"));
    }
    if (!pointWithinScene(scene, light)) {
      issues.push(sceneRenderingIssue("light_origin_out_of_bounds", "warning", "light", light.id, "Light origin is outside the scene bounds"));
    }
    if (!/^#[0-9a-f]{6}$/i.test(light.color)) {
      issues.push(sceneRenderingIssue("invalid_light_color", "warning", "light", light.id, "Light color should be a six-digit hex color"));
    }
    if (light.intensity !== undefined && (!Number.isFinite(light.intensity) || light.intensity < 0 || light.intensity > 1)) {
      issues.push(sceneRenderingIssue("invalid_light_intensity", "warning", "light", light.id, "Light intensity should be a finite number between 0 and 1", { intensity: light.intensity }));
    }
    if (light.brightRadius !== undefined && (!Number.isFinite(light.brightRadius) || light.brightRadius <= 0)) {
      issues.push(sceneRenderingIssue("invalid_light_bright_radius", "warning", "light", light.id, "Light bright radius should be greater than zero"));
    }
    if (light.dimRadius !== undefined && (!Number.isFinite(light.dimRadius) || light.dimRadius <= 0)) {
      issues.push(sceneRenderingIssue("invalid_light_dim_radius", "warning", "light", light.id, "Light dim radius should be greater than zero"));
    }
    if (!lightZonesOrdered(light)) {
      issues.push(sceneRenderingIssue("invalid_light_zone_radii", "warning", "light", light.id, "Bright light must fit inside the total radius and leave room for any dim zone"));
    }
  }
  for (const token of sceneTokens) {
    if (token.visionEnabled && tokenVisionOuterRadius(token) <= 0) {
      issues.push(sceneRenderingIssue("invalid_token_vision_radius", "warning", "token", token.id, "Token vision is enabled but the radius does not generate visible geometry"));
    }
    if (token.brightVisionRadius !== undefined && (!Number.isFinite(token.brightVisionRadius) || token.brightVisionRadius <= 0)) {
      issues.push(sceneRenderingIssue("invalid_token_bright_vision_radius", "warning", "token", token.id, "Token bright vision radius should be greater than zero"));
    }
    if (token.dimVisionRadius !== undefined && (!Number.isFinite(token.dimVisionRadius) || token.dimVisionRadius <= 0)) {
      issues.push(sceneRenderingIssue("invalid_token_dim_vision_radius", "warning", "token", token.id, "Token dim vision radius should be greater than zero"));
    }
    if (token.brightVisionRadius !== undefined && (token.dimVisionRadius ?? token.visionRadius) <= token.brightVisionRadius) {
      issues.push(sceneRenderingIssue("invalid_token_vision_zone_radii", "warning", "token", token.id, "Token bright vision radius should be less than dim vision radius"));
    }
    if (token.visionEnabled && !pointWithinScene(scene, centerOfToken(token))) {
      issues.push(sceneRenderingIssue("token_vision_origin_out_of_bounds", "warning", "token", token.id, "Token vision origin is outside the scene bounds"));
    }
  }
  const seenLights = new Map<string, string>();
  for (const light of scene.lights) {
    const lightKey = lightDiagnosticKey(light);
    const duplicateOf = seenLights.get(lightKey);
    if (duplicateOf) {
      issues.push(sceneRenderingIssue("duplicate_light_source", "warning", "light", light.id, "Light duplicates another source and may create redundant colored-light geometry", { duplicateOf }));
    } else {
      seenLights.set(lightKey, light.id);
    }
  }
  return issues;
}

function sceneRenderingIssue(code: string, severity: "warning" | "error", targetType: string, targetId: string, message: string, extra?: Record<string, unknown>): Record<string, unknown> {
  return { code, severity, targetType, targetId, message, ...extra };
}

function wallSegmentDiagnosticKey(wall: Wall): string {
  const start = `${wall.x1},${wall.y1}`;
  const end = `${wall.x2},${wall.y2}`;
  return start < end ? `${start}|${end}` : `${end}|${start}`;
}

function lightDiagnosticKey(light: Scene["lights"][number]): string {
  return [light.x, light.y, light.radius, light.brightRadius ?? "default", light.dimRadius ?? "default", light.color.toLowerCase(), light.intensity ?? "default"].join("|");
}

function wallsShareEndpoint(left: Wall, right: Wall): boolean {
  const leftStart = { x: left.x1, y: left.y1 };
  const leftEnd = { x: left.x2, y: left.y2 };
  const rightStart = { x: right.x1, y: right.y1 };
  const rightEnd = { x: right.x2, y: right.y2 };
  return [rightStart, rightEnd].some((point) => Math.hypot(point.x - leftStart.x, point.y - leftStart.y) < 0.001 || Math.hypot(point.x - leftEnd.x, point.y - leftEnd.y) < 0.001);
}

function pointWithinScene(scene: Scene, point: VisionPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.y >= 0 && point.x <= scene.width && point.y <= scene.height;
}

export function appendRenderingAuthoringFailureAudit(store: StateStore, userId: string, input: { campaignId: string; sceneId: string; attemptedAction: string; targetType: "fog" | "wall" | "light"; targetId?: string; reason: string; message: string }): AuditLog {
  return appendServerAuditLog(store, userId, { campaignId: input.campaignId, action: "scene.renderingAuthoring.failed", targetType: input.targetType, targetId: input.targetId, after: { sceneId: input.sceneId, attemptedAction: input.attemptedAction, targetType: input.targetType, targetId: input.targetId, reason: input.reason, message: input.message } });
}
