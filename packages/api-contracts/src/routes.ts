/** Typed builders for every public API path. */

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

export const routes = {
  health: "/api/v1/health",
  bootstrap: "/api/v1/auth/bootstrap",
  session: "/api/v1/auth/session",
  mcpResourceMetadata: "/.well-known/oauth-protected-resource/api/v1/mcp",
  mcpAuthorizationMetadata: "/.well-known/oauth-authorization-server",
  mcpRegister: "/api/v1/auth/mcp/register",
  mcpAuthorize: "/api/v1/auth/mcp/authorize",
  mcpToken: "/api/v1/auth/mcp/token",
  mcpGrants: "/api/v1/auth/mcp-grants",
  mcpGrant: (id: string) => `/api/v1/auth/mcp-grants/${pathPart(id)}`,
  sessionCookieUpgrade: "/api/v1/auth/session/upgrade-cookie",
  sessionCookieUpgradeConfirm: "/api/v1/auth/session/upgrade-cookie/confirm",
  profile: "/api/v1/auth/profile",
  register: "/api/v1/auth/register",
  login: "/api/v1/auth/login",
  logout: "/api/v1/auth/logout",
  passwordResetRequest: "/api/v1/auth/password-reset/request",
  passwordResetConfirm: "/api/v1/auth/password-reset/confirm",
  passwordChange: "/api/v1/auth/password/change",
  mfaStatus: "/api/v1/auth/mfa",
  mfaTotpEnroll: "/api/v1/auth/mfa/totp/enroll",
  mfaTotpConfirm: "/api/v1/auth/mfa/totp/confirm",
  mfaTotpDisable: "/api/v1/auth/mfa/totp",
  authSessions: "/api/v1/auth/sessions",
  authSession: (sessionId: string) =>
    `/api/v1/auth/sessions/${pathPart(sessionId)}`,
  oidcConfig: "/api/v1/auth/oidc/config",
  oidcStart: "/api/v1/auth/oidc/start",
  oidcCallback: "/api/v1/auth/oidc/callback",
  organizations: "/api/v1/organizations",
  organizationSession: "/api/v1/organization/session",
  organizationWorkspaceDefaults: "/api/v1/organization/workspace-defaults",
  organizationMembers: "/api/v1/organization/members",
  organizationMember: (memberId: string) =>
    `/api/v1/organization/members/${pathPart(memberId)}`,
  organizationInvites: "/api/v1/organization/invites",
  adminUsers: "/api/v1/admin/users",
  adminUser: (userId: string) => `/api/v1/admin/users/${pathPart(userId)}`,
  adminUserPasswordReset: (userId: string) =>
    `/api/v1/admin/users/${pathPart(userId)}/password-reset`,
  adminUserSessions: (userId: string) =>
    `/api/v1/admin/users/${pathPart(userId)}/sessions`,
  adminUserSessionsRevocationPlan: (userId: string) =>
    `/api/v1/admin/users/${pathPart(userId)}/sessions/revocation-plan`,
  adminSessions: "/api/v1/admin/sessions",
  adminSession: (sessionId: string) =>
    `/api/v1/admin/sessions/${pathPart(sessionId)}`,
  adminEmailOutbox: "/api/v1/admin/email-outbox",
  adminPluginReviews: "/api/v1/admin/plugins/reviews",
  adminPluginReview: (reviewKey: string) =>
    `/api/v1/admin/plugins/reviews/${pathPart(reviewKey)}`,
  adminScimGroupRoleMappings: "/api/v1/admin/scim/group-role-mappings",
  adminScimGroupRoleMappingPreview: "/api/v1/admin/scim/group-role-mappings/preview",
  adminScimGroupRoleMapping: (mappingId: string) =>
    `/api/v1/admin/scim/group-role-mappings/${pathPart(mappingId)}`,
  scimServiceProviderConfig: "/api/v1/scim/v2/ServiceProviderConfig",
  scimUsers: "/api/v1/scim/v2/Users",
  scimUser: (userId: string) => `/api/v1/scim/v2/Users/${pathPart(userId)}`,
  scimGroups: "/api/v1/scim/v2/Groups",
  scimGroup: (groupId: string) => `/api/v1/scim/v2/Groups/${pathPart(groupId)}`,
  adminAssetStorage: "/api/v1/admin/assets/storage",
  adminAssetMigration: "/api/v1/admin/assets/migrate",
  adminAssetCleanup: "/api/v1/admin/assets/cleanup",
  adminStorageOperations: "/api/v1/admin/storage/operations",
  adminOperationsMetrics: "/api/v1/admin/operations/metrics",
  adminRetentionOperations: "/api/v1/admin/retention/operations",
  adminRetentionPrune: "/api/v1/admin/retention/prune",
  adminStorageBackup: "/api/v1/admin/storage/backup",
  adminStorageRestoreDrill: "/api/v1/admin/storage/restore-drill",
  adminStorageRestore: "/api/v1/admin/storage/restore",
  adminJobs: "/api/v1/admin/jobs",
  adminJobOperations: "/api/v1/admin/jobs/operations",
  adminJobMetrics: "/api/v1/admin/jobs/metrics",
  adminJobAlerts: "/api/v1/admin/jobs/alerts",
  adminJob: (jobId: string) => `/api/v1/admin/jobs/${pathPart(jobId)}`,
  adminJobRetry: (jobId: string) =>
    `/api/v1/admin/jobs/${pathPart(jobId)}/retry`,
  adminJobCancel: (jobId: string) =>
    `/api/v1/admin/jobs/${pathPart(jobId)}/cancel`,
  adminAiPolicy: "/api/v1/admin/ai/policy",
  adminAiSignIn: "/api/v1/admin/ai/sign-in",
  campaigns: "/api/v1/campaigns",
  campaign: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}`,
  campaignMembers: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/members`,
  campaignPresence: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/presence`,
  campaignMember: (campaignId: string, memberId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/members/${pathPart(memberId)}`,
  campaignOwnershipTransfer: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ownership-transfer`,
  campaignDuplicate: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/duplicate`,
  characterClaims: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/character-claims`,
  characterClaimOffer: (campaignId: string, actorId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/actors/${pathPart(actorId)}/claim-offer`,
  characterClaim: (campaignId: string, actorId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/actors/${pathPart(actorId)}/claim`,
  partyRollRequests: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/party-roll-requests`,
  pushNotifications: () => "/api/v1/notifications/push",
  pushDevice: (subscriptionId: string) => `/api/v1/notifications/push/${pathPart(subscriptionId)}`,
  testPushDevice: (subscriptionId: string) => `/api/v1/notifications/push/${pathPart(subscriptionId)}/test`,
  diceFairness: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dice-fairness`,
  releaseHeldDice: (campaignId: string, reviewId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dice-fairness/${pathPart(reviewId)}/release`,
  tokenDetection: (campaignId: string, tokenId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/tokens/${pathPart(tokenId)}/detection`,
  partyRest: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/party-rest`,
  combatZones: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/combat-zones`,
  areaSpells: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/area-spells`,
  opportunityAttacks: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/opportunity-attacks`,
  tableRules: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/table-rules`,
  tableTools: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/table-tools`,
  partyRollChoices: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/party-roll-requests/choices`,
  answerPartyRoll: (campaignId: string, requestId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/party-roll-requests/${pathPart(requestId)}/actors/${pathPart(actorId)}/roll`,
  characterPlans: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/character-plans`,
  characterTransfers: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/character-transfers`,
  characterTransferCreate: (campaignId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/actors/${pathPart(actorId)}/transfers`,
  characterTransferAccept: (campaignId: string, transferId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/character-transfers/${pathPart(transferId)}/accept`,
  characterTransferDecline: (campaignId: string, transferId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/character-transfers/${pathPart(transferId)}/decline`,
  characterTransferCancel: (campaignId: string, transferId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/character-transfers/${pathPart(transferId)}/cancel`,
  campaignWebhooks: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks`,
  campaignWebhook: (campaignId: string, webhookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}`,
  campaignWebhookDisable: (campaignId: string, webhookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/disable`,
  campaignWebhookRotateSecret: (campaignId: string, webhookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/rotate-secret`,
  campaignWebhookDeliveries: (campaignId: string, webhookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/deliveries`,
  campaignWebhookTest: (campaignId: string, webhookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/test`,
  campaignWebhookRetry: (campaignId: string, webhookId: string, deliveryId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/deliveries/${pathPart(deliveryId)}/retry`,
  campaignWebhookDeliveryRetry: (campaignId: string, webhookId: string, deliveryId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/webhooks/${pathPart(webhookId)}/deliveries/${pathPart(deliveryId)}/retry`,
  campaignSessions: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/sessions`,
  campaignSearch: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/search`,
  campaignSession: (sessionId: string) =>
    `/api/v1/campaign-sessions/${pathPart(sessionId)}`,
  campaignSessionStart: (sessionId: string) =>
    `/api/v1/campaign-sessions/${pathPart(sessionId)}/start`,
  campaignSessionComplete: (sessionId: string) =>
    `/api/v1/campaign-sessions/${pathPart(sessionId)}/complete`,
  campaignArchive: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/archive`,
  campaignRestore: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/restore`,
  campaignInvites: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/invites`,
  acceptInvite: "/api/v1/invites/accept",
  invitePreview: "/api/v1/invites/preview",
  revokeInvite: (inviteId: string) =>
    `/api/v1/invites/${pathPart(inviteId)}/revoke`,
  worlds: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/worlds`,
  world: (worldId: string) => `/api/v1/worlds/${pathPart(worldId)}`,
  worldRecords: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/world-records`,
  worldRecord: (recordId: string) =>
    `/api/v1/world-records/${pathPart(recordId)}`,
  worldRecordLifecycle: (recordId: string) =>
    `/api/v1/world-records/${pathPart(recordId)}/lifecycle`,
  worldRelations: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/world-relations`,
  worldRelation: (relationId: string) =>
    `/api/v1/world-relations/${pathPart(relationId)}`,
  scenes: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/scenes`,
  importUniversalVtt: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/scenes/import-universal-vtt`,
  pageClips: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/page-clips`,
  libraryCopy: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/library-copy`,
  libraryCopyPreview: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/library-copy/preview`,
  sceneDuplications: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/scene-duplications`,
  campaignCall: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/call`,
  campaignTableDisplay: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/table-display`,
  fogPresets: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/fog-presets`,
  fogPreset: (campaignId: string, presetId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/fog-presets/${pathPart(presetId)}`,
  assets: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/assets`,
  assetStorage: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/assets/storage`,
  uploadAsset: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/assets/upload`,
  asset: (assetId: string) => `/api/v1/assets/${pathPart(assetId)}`,
  assetBlob: (assetId: string) => `/api/v1/assets/${pathPart(assetId)}/blob`,
  assetDeliveryUrl: (assetId: string) =>
    `/api/v1/assets/${pathPart(assetId)}/delivery-url`,
  assetDeliveryUrls: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/assets/delivery-urls`,
  assetLifecycle: (assetId: string) =>
    `/api/v1/assets/${pathPart(assetId)}/lifecycle`,
  scene: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}`,
  sceneDelegations: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/delegations`,
  sceneDelegation: (sceneId: string, userId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/delegations/${pathPart(userId)}`,
  scenePlayerPreview: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/player-preview`,
  sceneLevels: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/levels`,
  sceneVision: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/vision`,
  sceneVisionSample: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/vision/sample`,
  scenePathMeasurement: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/path-measurement`,
  sceneDifficultTerrain: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/difficult-terrain`,
  sceneDifficultTerrainRegion: (sceneId: string, regionId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/difficult-terrain/${pathPart(regionId)}`,
  sceneCoverOverrides: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/cover-overrides`,
  sceneCoverOverride: (sceneId: string, overrideId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/cover-overrides/${pathPart(overrideId)}`,
  sceneRenderingDiagnostics: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/rendering/diagnostics`,
  sceneAiEditsApply: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/ai-edits/apply-to-target`,
  sceneFog: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/fog`,
  sceneFogHistory: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/fog/history`,
  sceneFogUndo: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/fog/undo`,
  sceneEdits: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/edits`,
  sceneUndo: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/undo`,
  sceneFogApplyPreset: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/fog/apply-preset`,
  sceneFogRegion: (sceneId: string, fogId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/fog/${pathPart(fogId)}`,
  sceneWalls: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/walls`,
  sceneWall: (sceneId: string, wallId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/walls/${pathPart(wallId)}`,
  sceneLights: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/lights`,
  sceneLight: (sceneId: string, lightId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/lights/${pathPart(lightId)}`,
  sceneAnnotations: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/annotations`,
  sceneAnnotation: (sceneId: string, annotationId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/annotations/${pathPart(annotationId)}`,
  compendiumMonsterPlacements: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/compendium-monster-placements`,
  compendiumPlacementHistory: (sceneId: string, placementId: string) => `/api/v1/scenes/${pathPart(sceneId)}/compendium-monster-placements/${pathPart(placementId)}/history`,
  encounterMonsterPlacements: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/encounter-monster-placements`,
  tokens: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/tokens`,
  boardArt: (sceneId: string) => `/api/v1/scenes/${pathPart(sceneId)}/tokens/art`,
  tokenMoves: (sceneId: string) =>
    `/api/v1/scenes/${pathPart(sceneId)}/tokens/move`,
  token: (tokenId: string) => `/api/v1/tokens/${pathPart(tokenId)}`,
  tokenTarget: (tokenId: string) =>
    `/api/v1/tokens/${pathPart(tokenId)}/target`,
  actors: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/actors`,
  actor: (actorId: string) => `/api/v1/actors/${pathPart(actorId)}`,
  actorArt: (actorId: string) => `/api/v1/actors/${pathPart(actorId)}/art`,
  actorCalculationOverrides: (campaignId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/actors/${pathPart(actorId)}/calculation-overrides`,
  calculationOverrideClear: (overrideId: string) =>
    `/api/v1/calculation-overrides/${pathPart(overrideId)}/clear`,
  actorConcentrationEnd: (actorId: string) =>
    `/api/v1/actors/${pathPart(actorId)}/concentration/end`,
  items: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/items`,
  item: (itemId: string) => `/api/v1/items/${pathPart(itemId)}`,
  journals: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/journal`,
  journal: (entryId: string) => `/api/v1/journal/${pathPart(entryId)}`,
  journalBacklinks: (entryId: string) =>
    `/api/v1/journal/${pathPart(entryId)}/backlinks`,
  journalHistory: (entryId: string) =>
    `/api/v1/journal/${pathPart(entryId)}/history`,
  journalCanonReview: (entryId: string) =>
    `/api/v1/journal/${pathPart(entryId)}/canon-review`,
  presentations: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/presentations`,
  handouts: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/handouts`,
  handout: (handoutId: string) => `/api/v1/handouts/${pathPart(handoutId)}`,
  handoutRead: (handoutId: string) =>
    `/api/v1/handouts/${pathPart(handoutId)}/read`,
  chat: "/api/v1/chat/messages",
  chatMessage: (messageId: string) =>
    `/api/v1/chat/messages/${pathPart(messageId)}`,
  chatMessageModeration: (messageId: string) =>
    `/api/v1/chat/messages/${pathPart(messageId)}/moderation`,
  chatExport: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/chat/export`,
  dice: "/api/v1/dice/roll",
  rollableTables: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/rollable-tables`,
  cardDecks: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/card-decks`,
  cardDeck: (campaignId: string, deckId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/card-decks/${pathPart(deckId)}`,
  cardDeckActions: (campaignId: string, deckId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/card-decks/${pathPart(deckId)}/actions`,
  rollableTable: (campaignId: string, tableId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/rollable-tables/${pathPart(tableId)}`,
  drawRollableTable: (campaignId: string, tableId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/rollable-tables/${pathPart(tableId)}/draw`,
  diceMacros: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dice-macros`,
  campaignAudio: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/audio`,
  audioCue: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/audio/cue`,
  audioTrack: (trackId: string) => `/api/v1/audio/${pathPart(trackId)}`,
  diceMacro: (macroId: string) => `/api/v1/dice-macros/${pathPart(macroId)}`,
  encounters: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/encounters`,
  encounter: (encounterId: string) =>
    `/api/v1/encounters/${pathPart(encounterId)}`,
  combats: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/combats`,
  combatStart: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/combats/start`,
  combat: (combatId: string) => `/api/v1/combats/${pathPart(combatId)}`,
  combatEndTurn: (combatId: string) => `/api/v1/combats/${pathPart(combatId)}/end-turn`,
  combatMonsterPilot: (combatId: string) => `/api/v1/combats/${pathPart(combatId)}/monster-pilot`,
  combatant: (combatId: string, combatantId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/combatants/${pathPart(combatantId)}`,
  combatAudit: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/audit`,
  encounterRewards: (combatId: string) => `/api/v1/combats/${pathPart(combatId)}/dnd/settlement`,
  combatRewards: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/rewards`,
  combatEnvironmentMechanics: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/environment-mechanics`,
  combatEnvironmentMechanic: (combatId: string, mechanicId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/environment-mechanics/${pathPart(mechanicId)}`,
  combatEnvironmentMechanicTrigger: (combatId: string, mechanicId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/environment-mechanics/${pathPart(mechanicId)}/trigger`,
  combatEffectSchedulePreview: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/effects/preview`,
  combatEffectScheduleAdvance: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/effects/advance`,
  combatLegendaryActionSpend: (combatId: string, actorId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/legendary-actions/${pathPart(actorId)}/spend`,
  dnd5eSpellHelperPreview: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/spell-helper/preview`,
  combatActionDefense: (combatId: string, actionId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/actions/${pathPart(actionId)}/defense`,
  combatActionConfirm: (combatId: string, actionId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/actions/${pathPart(actionId)}/confirm`,
  combatActionReject: (combatId: string, actionId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/actions/${pathPart(actionId)}/reject`,
  proposals: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/proposals`,
  proposal: (proposalId: string) => `/api/v1/proposals/${pathPart(proposalId)}`,
  proposalApprove: (proposalId: string) =>
    `/api/v1/proposals/${pathPart(proposalId)}/approve`,
  proposalReject: (proposalId: string) =>
    `/api/v1/proposals/${pathPart(proposalId)}/reject`,
  proposalApply: (proposalId: string) =>
    `/api/v1/proposals/${pathPart(proposalId)}/apply`,
  proposalRevert: (proposalId: string) =>
    `/api/v1/proposals/${pathPart(proposalId)}/revert`,
  aiThreads: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/threads`,
  aiPolicy: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/policy`,
  aiModels: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/models`,
  aiSignIn: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/sign-in`,
  aiPrivacyPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/privacy/preview`,
  aiPrivacyPrune: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/privacy/prune`,
  aiUsage: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/usage`,
  aiEvaluations: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/evaluations`,
  aiMemory: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/memory`,
  aiMemoryExtract: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/memory/extract`,
  aiMemoryFact: (factId: string) => `/api/v1/ai/memory/${pathPart(factId)}`,
  aiMemoryApprove: (factId: string) =>
    `/api/v1/ai/memory/${pathPart(factId)}/approve`,
  aiMemoryReject: (factId: string) =>
    `/api/v1/ai/memory/${pathPart(factId)}/reject`,
  aiToolCalls: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/tool-calls`,
  aiToolCallRetry: (campaignId: string, toolCallId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/tool-calls/${pathPart(toolCallId)}/retry`,
  aiSessionRecap: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/session-recap`,
  aiEncounterDesign: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/encounter-design`,
  aiGenerateMapAsset: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/generate-map-asset`,
  aiGenerateAudioAsset: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/generate-audio-asset`,
  aiGenerateTokenAsset: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/ai/generate-token-asset`,
  mcp: "/api/v1/mcp",
  agentBoardCapture: (captureId: string) =>
    `/api/v1/agent/board-captures/${pathPart(captureId)}`,
  agentBoardCaptureSubmit: (requestId: string) =>
    `/api/v1/agent/board-captures/${pathPart(requestId)}`,
  systems: "/api/v1/systems",
  campaignSystems: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems`,
  campaignCompatibility: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/compatibility`,
  campaignSystem: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}`,
  campaignSystemBinding: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/binding`,
  systemCharacterTemplates: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/character-templates`,
  systemCharacterOrigins: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/character-origins`,
  systemCharacters: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/characters`,
  systemCharacterPreview: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/characters/preview`,
  systemMonsters: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/monsters`,
  systemCharacterImport: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/characters/import`,
  systemCharacterImportPreview: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/characters/import/preview`,
  systemCharacterExport: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/character-export`,
  systemCharacterHistory: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/advancement/history`,
  systemCharacterUndo: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/advancement/undo`,
  systemCharacterDuplicate: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/duplicate`,
  systemEncounterThreats: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/encounter-threats`,
  systemEncounterPlan: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/encounter-plan`,
  systemCompendium: (campaignId: string, systemId: string, query: { q?: string; type?: string; types?: string[] } = {}) => {
    const path = `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/compendium`;
    const params = new URLSearchParams();
    if (query.q?.trim()) params.set("q", query.q.trim());
    if (query.type?.trim()) params.set("type", query.type.trim());
    const types = query.types?.map((type) => type.trim()).filter(Boolean) ?? [];
    if (types.length > 0) params.set("types", types.join(","));
    const suffix = params.toString();
    return suffix ? `${path}?${suffix}` : path;
  },
  dndRulebooks: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/rulebooks`,
  dndRulebook: (campaignId: string, bookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/rulebooks/${pathPart(bookId)}`,
  dndRulebookCampaign: (campaignId: string, bookId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/rulebooks/${pathPart(bookId)}/campaign`,
  dndBookReadings: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/book-readings`,
  dndBookReading: (campaignId: string, readingId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/book-readings/${pathPart(readingId)}`,
  dndBookReadingBook: (campaignId: string, readingId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/book-readings/${pathPart(readingId)}/book`,
  dndBeyondCopy: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/beyond-copy`,
  dndBeyondCopyRun: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/beyond-copy/run`,
  dndBeyondCopyFile: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/beyond-copy/file`,
  dndBeyondReadings: (campaignId: string) => `/api/v1/campaigns/${pathPart(campaignId)}/dnd/beyond-copy/readings`,
  dndCustomContent: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/custom-content`,
  dndHomebrewPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/custom-content/characters/preview`,
  dndHomebrewApply: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/custom-content/characters/apply`,
  dndCustomContentPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/custom-content/preview`,
  dndCustomContentItem: (campaignId: string, itemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/custom-content/${pathPart(itemId)}`,
  dndMonsterTemplates: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-templates`,
  dndMonsterTemplatesPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-templates/preview`,
  dndMonsterTemplate: (campaignId: string, templateId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-templates/${pathPart(templateId)}`,
  dndMonsterBases: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-bases`,
  dndMonsterVariants: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-variants`,
  dndMonsterVariantsPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/monster-variants/preview`,
  dndCharacterReviews: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/character-reviews`,
  dndCharacterReviewPolicy: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/character-review-policy`,
  dndCharacterReviewSubmit: (campaignId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/character-reviews/${pathPart(actorId)}/submit`,
  dndCharacterReviewDecision: (campaignId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/character-reviews/${pathPart(actorId)}/decision`,
  dndInventory: (campaignId: string, actorId?: string) => {
    const path = `/api/v1/campaigns/${pathPart(campaignId)}/dnd/inventory`;
    return actorId ? `${path}?actorId=${pathPart(actorId)}` : path;
  },
  dndPartyStash: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/party-stash`,
  dndMerchants: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants`,
  dndMerchant: (campaignId: string, merchantId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants/${pathPart(merchantId)}`,
  dndMerchantHaggle: (campaignId: string, merchantId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants/${pathPart(merchantId)}/haggle`,
  dndMerchantCheckout: (campaignId: string, merchantId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants/${pathPart(merchantId)}/checkout`,
  dndMerchantBuy: (campaignId: string, merchantId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants/${pathPart(merchantId)}/buy`,
  dndMerchantSell: (campaignId: string, merchantId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/merchants/${pathPart(merchantId)}/sell`,
  dndInventoryItem: (campaignId: string, itemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/inventory/items/${pathPart(itemId)}`,
  dndInventoryTransfer: (campaignId: string, itemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/inventory/items/${pathPart(itemId)}/transfer`,
  dndInventoryConsumeAmmunition: (campaignId: string, weaponItemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/inventory/items/${pathPart(weaponItemId)}/consume-ammunition`,
  dndCombatLoot: (combatId: string) =>
    `/api/v1/combats/${pathPart(combatId)}/dnd/loot`,
  dndLootClaim: (campaignId: string, itemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/loot/${pathPart(itemId)}/claim`,
  dndLootAssignment: (campaignId: string, itemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/loot/${pathPart(itemId)}/assignment`,
  systemActorCompendium: (
    campaignId: string,
    systemId: string,
    actorId: string,
  ) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/compendium`,
  systemActorPurchase: (
    campaignId: string,
    systemId: string,
    actorId: string,
  ) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/purchase`,
  systemActorConditions: (
    campaignId: string,
    systemId: string,
    actorId: string,
  ) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/conditions`,
  systemActorCondition: (
    campaignId: string,
    systemId: string,
    actorId: string,
    conditionId: string,
  ) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/conditions/${pathPart(conditionId)}`,
  systemActorAdvancement: (
    campaignId: string,
    systemId: string,
    actorId: string,
  ) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/advancement`,
  systemActorRulesValidation: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/rules-validation`,
  systemActorCalculationExplanation: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/calculation-explanation`,
  systemControlledCreatures: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/controlled-creatures`,
  systemControlledCreaturesPreview: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/controlled-creatures/preview`,
  systemControlledCreatureCommand: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/controlled-creatures/${pathPart(actorId)}/command`,
  systemControlledCreatureEnd: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/controlled-creatures/${pathPart(actorId)}/end`,
  systemControlledCreatureConcentrationEnd: (campaignId: string, systemId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/controlled-creatures/concentration/end`,
  systemActorRulesPreview: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/rules-preview`,
  systemActorTypedDamageApply: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/typed-damage/apply`,
  systemActorCombatVitals: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/combat-vitals`,
  systemActorPendingAdvancement: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/advancement/pending`,
  dndRulesMutationUndo: (campaignId: string, mutationId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dnd/rules-mutations/${pathPart(mutationId)}/undo`,
  systemActorSpellPreparationPreview: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/spell-preparation/preview`,
  systemActorSpellPreparationApply: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/spell-preparation/apply`,
  systemActorAttunement: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/attunement`,
  systemActorAdvance: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/advance`,
  systemActorRest: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/rest`,
  systemActorSheet: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/sheet`,
  systemActorHeroicInspirationGrant: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/heroic-inspiration/grant`,
  systemActorHeroicInspirationReroll: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/heroic-inspiration/reroll`,
  systemActorRoll: (campaignId: string, systemId: string, actorId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/systems/${pathPart(systemId)}/actors/${pathPart(actorId)}/roll`,
  plugins: "/api/v1/plugins",
  pluginRegistrySync: "/api/v1/plugins/registry/sync",
  campaignPlugins: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins`,
  campaignPluginReview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/manage`,
  manageCampaignPlugin: (campaignId: string, pluginId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/${pathPart(pluginId)}/manage`,
  campaignPlugin: (campaignId: string, pluginId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/${pathPart(pluginId)}`,
  pluginStorage: (campaignId: string, pluginId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/${pathPart(pluginId)}/storage`,
  pluginStorageEntry: (campaignId: string, pluginId: string, key: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/${pathPart(pluginId)}/storage/${pathPart(key)}`,
  pluginChatCommand: (campaignId: string, pluginId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/plugins/${pathPart(pluginId)}/chat-command`,
  exportCampaign: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/export`,
  exportCampaignStream: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/export/stream`,
  dogfoodReportBundle: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/dogfood-report-bundle`,
  campaignArchiveImportOperations: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/archive-import-operations`,
  campaignArchiveImportOperationPreview: (campaignId: string, operationId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/archive-import-operations/${pathPart(operationId)}/preview`,
  campaignArchiveImportOperationRollback: (campaignId: string, operationId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/archive-import-operations/${pathPart(operationId)}/rollback`,
  importCampaign: "/api/v1/import/campaign",
  importCampaignStream: "/api/v1/import/campaign/stream",
  campaignRolls: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/rolls`,
  campaignRollVerify: (campaignId: string, rollId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/rolls/${pathPart(rollId)}/verify`,
  campaignSnapshot: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/snapshot`,
  contentImports: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/content-imports`,
  contentImportPreview: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/content-imports/preview`,
  contentImportPdfAi: (campaignId: string) =>
    `/api/v1/campaigns/${pathPart(campaignId)}/content-imports/pdf/ai`,
  contentImport: (importId: string) =>
    `/api/v1/content-imports/${pathPart(importId)}`,
  contentImportApply: (importId: string) =>
    `/api/v1/content-imports/${pathPart(importId)}/apply`,
  contentImportRollback: (importId: string) =>
    `/api/v1/content-imports/${pathPart(importId)}/rollback`,
  contentImportDelete: (importId: string) =>
    `/api/v1/content-imports/${pathPart(importId)}`,
  openApi: "/api/v1/openapi.json",
} as const;
