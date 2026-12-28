import { areaSpellSchemas } from "./area-spells.js";
import { characterManagementSchemas } from "./character-management.js";
import { characterPlanSchemas } from "./character-plans.js";
import { rulebookSchemas } from "./rulebooks.js";
import { bookReadingSchemas } from "./book-readings.js";
import { beyondCopySchemas } from "./beyond-copy.js";
import { characterPortabilitySchemas } from "./character-portability.js";
import { combatZoneSchemas } from "./combat-zones.js";
import { apiContractPolicy } from "./contract-policy.js";
import { detectionSchemas } from "./detection.js";
import { diceFairnessSchemas } from "./dice-fairness.js";
import { dndHomebrewSchemas } from "./dnd-homebrew.js";
import { encounterRewardSchemas } from "./encounter-rewards.js";
import {
  arrayOf, campaignRoleSchema, dateTimeSchema, idSchema, idTimestampProperties, nullableStringSchema, operatorTargetSetHashSchema,
  schemaRef, scimStrongEtagSchema, stringSchema, systemCapabilityValues,
} from "./openapi-helpers.js";
import { opportunitySchemas } from "./opportunity-attacks.js";
import { partyRestSchemas } from "./party-rest.js";
import { pluginLifecycleSchemas } from "./plugin-lifecycle.js";
import { pushNotificationSchemas } from "./push-notifications.js";
import { sceneLevelSchemas } from "./scene-level-schemas.js";
import { tableRuleSchemas } from "./table-rules.js";
import { tableToolsSchemas } from "./table-tools.js";

export const identitySchemas = {
  ...tableRuleSchemas,
  ...pluginLifecycleSchemas,
  ...tableToolsSchemas,
  ...encounterRewardSchemas,
  ...areaSpellSchemas,
  ...combatZoneSchemas,
  ...opportunitySchemas,
  ...characterPortabilitySchemas,
  ...characterPlanSchemas,
  ...rulebookSchemas,
  ...bookReadingSchemas,
  ...beyondCopySchemas,
  ...characterManagementSchemas,
  ...detectionSchemas,
  ...diceFairnessSchemas,
  ...pushNotificationSchemas,
  ...partyRestSchemas,
  ...dndHomebrewSchemas,
  ...sceneLevelSchemas,
  ErrorResponse: {
    type: "object",
    additionalProperties: true,
    required: ["error"],
    properties: {
      error: {
        type: "string",
        description: "Stable machine-readable error identifier.",
      },
      message: {
        type: "string",
        description:
          "Human-readable error summary safe to show to an operator or caller.",
      },
      code: {
        type: "string",
        description:
          "Optional finer-grained machine-readable code for domain failures.",
      },
      details: {
        description:
          "Optional structured route-specific validation or conflict details.",
      },
      requestId: {
        type: "string",
        description:
          "Optional request correlation identifier when the deployment provides one.",
      },
    },
  },
  StaleWriteConflictResponse: {
    type: "object",
    additionalProperties: true,
    required: ["error", "message"],
    properties: {
      error: { type: "string", enum: ["conflict"] },
      code: stringSchema,
      message: stringSchema,
      resourceType: stringSchema,
      resourceId: idSchema,
      expectedUpdatedAt: { type: "string", format: "date-time" },
      currentUpdatedAt: { type: "string", format: "date-time" },
      current: { type: "object", additionalProperties: true },
    },
  },
  RulesManagedPatchConflictResponse: {
    type: "object",
    additionalProperties: false,
    required: ["error", "code", "message", "resourceType", "resourceId", "managedRoots"],
    properties: {
      error: { type: "string", enum: ["conflict"] },
      code: {
        type: "string",
        enum: ["character_review_route_required", "rules_managed_patch_requires_review"],
      },
      message: stringSchema,
      resourceType: { type: "string", enum: ["actor", "item"] },
      resourceId: idSchema,
      managedRoots: { type: "array", minItems: 1, uniqueItems: true, items: stringSchema },
    },
  },
  UnsupportedSystemCapabilityResponse: {
    type: "object",
    additionalProperties: false,
    required: ["error", "systemId", "capability", "message"],
    properties: {
      error: {
        type: "string",
        enum: ["unsupported_system_capability"],
      },
      systemId: idSchema,
      capability: {
        type: "string",
        enum: systemCapabilityValues,
      },
      message: {
        type: "string",
        minLength: 1,
      },
    },
  },
  PaginationMeta: {
    type: "object",
    additionalProperties: false,
    required: ["limit", "offset", "totalCount"],
    properties: {
      nextCursor: {
        type: "string",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: apiContractPolicy.pagination.maxLimit,
      },
      offset: {
        type: "integer",
        minimum: 0,
      },
      totalCount: {
        type: "integer",
        minimum: 0,
      },
    },
  },
  HealthStatus: {
    type: "object",
    additionalProperties: false,
    required: ["ok", "version", "service", "apiCompatibility", "buildFingerprint"],
    properties: {
      ok: { type: "boolean" },
      version: stringSchema,
      service: stringSchema,
      apiCompatibility: stringSchema,
      buildFingerprint: stringSchema,
      error: stringSchema,
      workerPrincipals: schemaRef("WorkerPrincipalPosture"),
      dependencies: schemaRef("HealthDependencies"),
      storageBackup: schemaRef("StorageBackupSchedulerStatus"),
      aiPolicy: schemaRef("HealthAiPolicyStatus"),
    },
  },
  HealthDependencyStatus: {
    type: "object",
    additionalProperties: false,
    required: ["ok"],
    properties: {
      ok: { type: "boolean" },
      reason: stringSchema,
    },
  },
  HealthDependencies: {
    type: "object",
    additionalProperties: false,
    required: ["state", "assets", "assetSigning"],
    properties: {
      state: schemaRef("HealthDependencyStatus"),
      assets: schemaRef("HealthDependencyStatus"),
      assetSigning: schemaRef("HealthDependencyStatus"),
    },
  },
  HealthAiPolicyStatus: {
    type: "object",
    additionalProperties: false,
    required: ["enabled", "status", "contextScopes", "retentionDays"],
    properties: {
      enabled: { type: "boolean" },
      status: stringSchema,
      contextScopes: arrayOf(stringSchema),
      retentionDays: { type: "integer", minimum: 0 },
    },
  },
  StorageBackupSchedulerStatus: {
    type: "object",
    additionalProperties: false,
    required: ["enabled", "running", "runOnStart", "reason"],
    properties: {
      enabled: { type: "boolean" },
      running: { type: "boolean" },
      runOnStart: { type: "boolean" },
      reason: stringSchema,
      intervalSeconds: { type: "number", exclusiveMinimum: 0 },
      lastRun: {
        type: "object",
        additionalProperties: false,
        required: ["trigger", "status", "startedAt", "completedAt", "reason"],
        properties: {
          trigger: { type: "string", enum: ["startup", "interval"] },
          status: { type: "string", enum: ["succeeded", "failed", "skipped"] },
          startedAt: { type: "string", format: "date-time" },
          completedAt: { type: "string", format: "date-time" },
          fileName: stringSchema,
          sizeBytes: { type: "integer", minimum: 0 },
          reason: stringSchema,
          paired: { type: "boolean" },
          assetSnapshotId: stringSchema,
          assetObjectCount: { type: "integer", minimum: 0 },
          assetSizeBytes: { type: "integer", minimum: 0 },
          restoreDrillStatus: { type: "string", enum: ["passed", "failed"] },
          error: stringSchema,
        },
      },
    },
  },
  WorkerPrincipalPosture: {
    type: "object",
    additionalProperties: false,
    required: [
      "profileEnabled",
      "configured",
      "ready",
      "identityCount",
      "tokenHashCount",
      "invalidEntryCount",
      "missingInProduction",
      "invalidInProduction",
    ],
    properties: {
      profileEnabled: { type: "boolean" },
      configured: { type: "boolean" },
      ready: { type: "boolean" },
      identityCount: { type: "integer", minimum: 0 },
      tokenHashCount: { type: "integer", minimum: 0 },
      invalidEntryCount: { type: "integer", minimum: 0 },
      missingInProduction: { type: "boolean" },
      invalidInProduction: { type: "boolean" },
    },
  },
  ServerAdminPosture: {
    type: "object",
    additionalProperties: true,
    properties: {
      configured: { type: "boolean" },
      count: { type: "integer", minimum: 0 },
    },
  },
  BootstrapStatus: {
    type: "object",
    additionalProperties: true,
    required: [
      "required",
      "userCount",
      "campaignCount",
      "publicRegistration",
      "serverAdmins",
    ],
    properties: {
      required: { type: "boolean" },
      userCount: { type: "integer", minimum: 0 },
      campaignCount: { type: "integer", minimum: 0 },
      publicRegistration: { type: "boolean" },
      emailDelivery: { type: "boolean", description: "Whether this server can send email, such as a password reset link." },
      serverAdmins: schemaRef("ServerAdminPosture"),
    },
  },
  BootstrapOwnerRequest: {
    type: "object",
    additionalProperties: false,
    required: ["email", "displayName", "password"],
    properties: {
      email: { type: "string", format: "email" },
      displayName: { type: "string", minLength: 1, maxLength: 80 },
      password: { type: "string", minLength: 8 },
      campaignName: stringSchema,
      campaignDescription: stringSchema,
      defaultSystemId: idSchema,
      starterAdventure: { type: "string", enum: ["ember-vault"] },
    },
  },
  LoginRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      userId: idSchema,
      email: { type: "string", format: "email" },
      password: stringSchema,
      mfaCode: stringSchema,
      recoveryCode: stringSchema,
    },
    anyOf: [{ required: ["userId"] }, { required: ["email"] }],
  },
  RegisterRequest: {
    type: "object",
    additionalProperties: false,
    required: ["email", "displayName", "password"],
    properties: {
      email: { type: "string", format: "email" },
      displayName: { type: "string", minLength: 1, maxLength: 80 },
      password: { type: "string", minLength: 8 },
    },
  },
  PasswordResetRequest: {
    type: "object",
    additionalProperties: false,
    required: ["email"],
    properties: {
      email: { type: "string", format: "email" },
      returnTo: stringSchema,
    },
  },
  PasswordResetConfirmRequest: {
    type: "object",
    additionalProperties: false,
    required: ["token", "password"],
    properties: {
      token: stringSchema,
      password: { type: "string", minLength: 8 },
      mfaCode: stringSchema,
      recoveryCode: stringSchema,
    },
  },
  PasswordChangeRequest: {
    type: "object",
    additionalProperties: false,
    required: ["currentPassword", "newPassword"],
    properties: {
      currentPassword: stringSchema,
      newPassword: { type: "string", minLength: 8 },
    },
  },
  OkResponse: {
    type: "object",
    additionalProperties: false,
    required: ["ok"],
    properties: {
      ok: { type: "boolean" },
    },
  },
  PublicUser: {
    type: "object",
    additionalProperties: true,
    required: ["id", "displayName", "createdAt", "updatedAt"],
    properties: {
      ...idTimestampProperties,
      displayName: stringSchema,
      email: { type: "string", format: "email" },
      serverAdmin: { type: "boolean" },
      disabledAt: { type: "string", format: "date-time" },
      mfa: {
        $ref: "#/components/schemas/PublicMfaInfo",
      },
      preferences: schemaRef("UserPreferences"),
    },
  },
  UserPreferences: {
    type: "object",
    additionalProperties: false,
    required: ["theme", "dice3dEnabled", "reducedMotion", "chatNotifications"],
    properties: {
      theme: { type: "string", enum: ["midnight", "ember"] },
      dice3dEnabled: { type: "boolean" },
      reducedMotion: { type: "boolean" },
      interfaceSounds: { type: "object", additionalProperties: false, required: ["enabled", "volume"], properties: { enabled: { type: "boolean" }, volume: { type: "number", minimum: 0, maximum: 1 } } },
      chatNotifications: { type: "string", enum: ["all", "mentions", "none"] },
    },
  },
  UserProfileResponse: {
    type: "object",
    additionalProperties: false,
    required: ["user"],
    properties: { user: schemaRef("PublicUser") },
  },
  UserProfilePatchRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUpdatedAt"],
    properties: {
      expectedUpdatedAt: { type: "string", format: "date-time" },
      displayName: { type: "string", minLength: 1, maxLength: 100 },
      preferences: {
        type: "object",
        additionalProperties: false,
        properties: {
          theme: { type: "string", enum: ["midnight", "ember"] },
          dice3dEnabled: { type: "boolean" },
          reducedMotion: { type: "boolean" },
          interfaceSounds: { type: "object", additionalProperties: false, required: ["enabled", "volume"], properties: { enabled: { type: "boolean" }, volume: { type: "number", minimum: 0, maximum: 1 } } },
          chatNotifications: { type: "string", enum: ["all", "mentions", "none"] },
        },
      },
    },
  },
  PublicMfaInfo: {
    type: "object",
    additionalProperties: false,
    required: ["totpEnabled", "totpPending", "recoveryCodeCount"],
    properties: {
      totpEnabled: { type: "boolean" },
      totpPending: { type: "boolean" },
      recoveryCodeCount: { type: "integer", minimum: 0 },
      enabledAt: { type: "string", format: "date-time" },
      lastVerifiedAt: { type: "string", format: "date-time" },
    },
  },
  UserSession: {
    type: "object",
    additionalProperties: true,
    required: ["id", "userId", "expiresAt", "createdAt", "updatedAt"],
    properties: {
      ...idTimestampProperties,
      userId: idSchema,
      activeOrganizationId: idSchema,
      expiresAt: { type: "string", format: "date-time" },
      lastSeenAt: { type: "string", format: "date-time" },
    },
  },
  SessionCookieUpgradeRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUserId"],
    properties: {
      expectedUserId: {
        ...idSchema,
        description:
          "User id associated with the legacy bearer. The server fails closed instead of moving a credential across accounts.",
      },
    },
  },
  SessionCookieUpgradeResponse: {
    type: "object",
    additionalProperties: false,
    required: ["ok", "session", "upgradeExpiresAt"],
    properties: {
      ok: { type: "boolean", enum: [true] },
      session: schemaRef("UserSession"),
      upgradeExpiresAt: {
        type: "string",
        format: "date-time",
        description:
          "Deadline for confirming the pending cookie child before it expires. The legacy bearer remains active until confirmation succeeds.",
      },
    },
  },
  SessionCookieUpgradeConfirmRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUserId"],
    properties: {
      expectedUserId: {
        ...idSchema,
        description:
          "Same expected user id sent to the upgrade route. It must match both the pending cookie child and its legacy parent.",
      },
    },
  },
  SessionCookieUpgradeConfirmResponse: {
    type: "object",
    additionalProperties: false,
    required: ["ok", "upgradeConfirmed", "session"],
    properties: {
      ok: { type: "boolean", enum: [true] },
      upgradeConfirmed: { type: "boolean", enum: [true] },
      session: schemaRef("UserSession"),
    },
  },
  MfaTotpEnrollRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      currentPassword: stringSchema,
    },
  },
  MfaTotpEnrollResponse: {
    type: "object",
    additionalProperties: false,
    required: ["secret", "otpauthUrl", "mfa"],
    properties: {
      secret: stringSchema,
      otpauthUrl: stringSchema,
      mfa: schemaRef("PublicMfaInfo"),
    },
  },
  MfaTotpConfirmRequest: {
    type: "object",
    additionalProperties: false,
    required: ["code"],
    properties: {
      code: stringSchema,
    },
  },
  MfaTotpConfirmResponse: {
    type: "object",
    additionalProperties: false,
    required: ["recoveryCodes", "mfa", "user"],
    properties: {
      recoveryCodes: arrayOf(stringSchema),
      mfa: schemaRef("PublicMfaInfo"),
      user: schemaRef("PublicUser"),
    },
  },
  MfaTotpDisableRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      currentPassword: stringSchema,
      mfaCode: stringSchema,
      recoveryCode: stringSchema,
    },
  },
  MfaTotpDisableResponse: {
    type: "object",
    additionalProperties: false,
    required: ["mfa", "user"],
    properties: {
      mfa: schemaRef("PublicMfaInfo"),
      user: schemaRef("PublicUser"),
    },
  },
  OidcPublicConfig: {
    type: "object",
    additionalProperties: false,
    required: ["enabled"],
    properties: {
      enabled: { type: "boolean" },
      issuer: stringSchema,
      clientId: stringSchema,
      scope: stringSchema,
      displayName: stringSchema,
      redirectUri: stringSchema,
    },
  },
  OidcStartRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      returnTo: stringSchema,
    },
  },
  OidcStartResponse: {
    type: "object",
    additionalProperties: true,
    required: ["authorizationUrl", "expiresAt", "provider"],
    properties: {
      authorizationUrl: stringSchema,
      expiresAt: { type: "string", format: "date-time" },
      provider: {
        type: "object",
        additionalProperties: false,
        required: ["issuer", "clientId", "scope", "displayName", "redirectUri"],
        properties: {
          issuer: stringSchema,
          clientId: stringSchema,
          scope: stringSchema,
          displayName: stringSchema,
          redirectUri: stringSchema,
        },
      },
    },
  },
  AuthIdentity: {
    type: "object",
    additionalProperties: true,
    required: ["id", "userId", "provider", "issuer", "subject"],
    properties: {
      id: idSchema,
      userId: idSchema,
      provider: { type: "string", enum: ["oidc"] },
      issuer: stringSchema,
      subject: stringSchema,
      email: { type: "string", format: "email" },
    },
  },
  OidcCallbackResponse: {
    allOf: [
      schemaRef("LoginResponse"),
      {
        type: "object",
        additionalProperties: true,
        properties: {
          identity: schemaRef("AuthIdentity"),
        },
      },
    ],
  },
  CampaignMember: {
    type: "object",
    additionalProperties: true,
    required: ["id", "campaignId", "userId", "role", "createdAt", "updatedAt"],
    properties: {
      ...idTimestampProperties,
      campaignId: idSchema,
      userId: idSchema,
      role: campaignRoleSchema,
      user: schemaRef("CampaignMemberUser"),
      active: { type: "boolean" },
      permissions: arrayOf(stringSchema),
    },
  },
  CampaignMemberUser: {
    type: "object",
    additionalProperties: false,
    required: ["id", "displayName"],
    properties: {
      id: idSchema,
      displayName: stringSchema,
      email: { type: "string", format: "email" },
    },
  },
  CampaignMemberSnapshot: {
    allOf: [
      schemaRef("CampaignMember"),
      {
        type: "object",
        additionalProperties: true,
        required: ["user", "active", "permissions"],
        properties: {
          user: schemaRef("CampaignMemberUser"),
          active: { type: "boolean" },
          permissions: arrayOf(stringSchema),
        },
      },
    ],
  },
  CampaignInvite: {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "campaignId",
      "role",
      "invitedByUserId",
      "expiresAt",
      "createdAt",
      "updatedAt",
      "status",
    ],
    properties: {
      ...idTimestampProperties,
      campaignId: idSchema,
      email: { type: "string", format: "email" },
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      invitedByUserId: idSchema,
      acceptedByUserId: idSchema,
      acceptedAt: { type: "string", format: "date-time" },
      expiresAt: { type: "string", format: "date-time" },
      revokedAt: { type: "string", format: "date-time" },
      status: {
        type: "string",
        enum: ["pending", "accepted", "expired", "revoked"],
      },
    },
  },
  OrganizationInvite: {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "campaignId",
      "role",
      "invitedByUserId",
      "expiresAt",
      "createdAt",
      "updatedAt",
      "status",
      "campaign",
    ],
    properties: {
      ...idTimestampProperties,
      campaignId: idSchema,
      email: { type: "string", format: "email" },
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      invitedByUserId: idSchema,
      acceptedByUserId: idSchema,
      acceptedAt: { type: "string", format: "date-time" },
      expiresAt: { type: "string", format: "date-time" },
      revokedAt: { type: "string", format: "date-time" },
      status: {
        type: "string",
        enum: ["pending", "accepted", "expired", "revoked"],
      },
      campaign: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name"],
        properties: {
          id: idSchema,
          name: stringSchema,
        },
      },
    },
  },
  CampaignInviteCreateRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      email: { type: "string", format: "email" },
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      expiresInDays: { type: "integer", minimum: 1, maximum: 30 },
      expectedUpdatedAt: dateTimeSchema,
    },
  },
  OrganizationInviteCreateRequest: {
    type: "object",
    additionalProperties: false,
    required: ["campaignId", "expectedCampaignUpdatedAt"],
    properties: {
      campaignId: idSchema,
      email: { type: "string", format: "email" },
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      expiresInDays: { type: "integer", minimum: 1, maximum: 30 },
      expectedCampaignUpdatedAt: dateTimeSchema,
    },
  },
  CampaignInviteCreateResponse: {
    type: "object",
    additionalProperties: false,
    required: ["invite", "token", "acceptUrl"],
    properties: {
      invite: schemaRef("CampaignInvite"),
      token: { type: "string", pattern: "^oti_" },
      acceptUrl: stringSchema,
      campaignUpdatedAt: dateTimeSchema,
    },
  },
  InviteAcceptRequest: {
    type: "object",
    additionalProperties: false,
    required: ["token", "expectedUpdatedAt"],
    if: { required: ["accountMode"] },
    then: { required: ["email", "password"], not: { required: ["userId"] } },
    not: {
      required: ["expectedUserId"],
      anyOf: ["accountMode", "userId", "email", "displayName", "password", "mfaCode", "recoveryCode"].map((field) => ({ required: [field] })),
    },
    properties: {
      token: { type: "string", pattern: "^oti_" },
      expectedUserId: { ...idSchema, pattern: "\\S", description: "Require an active session for this user. Omit all account credentials when using this check." },
      accountMode: { type: "string", enum: ["existing", "new"], description: "Require the selected account path with email and password. Omit for a signed-in or legacy client." },
      userId: idSchema,
      email: { type: "string", format: "email" },
      displayName: { type: "string", minLength: 1, maxLength: 80 },
      password: { type: "string", minLength: 8 },
      expectedUpdatedAt: dateTimeSchema,
      mfaCode: stringSchema,
      recoveryCode: stringSchema,
    },
  },
  InviteAcceptResponse: {
    type: "object",
    additionalProperties: false,
    required: ["token", "session", "user", "serverAdmin", "invite", "membership", "campaign"],
    properties: {
      token: { type: "string", pattern: "^ots_" },
      session: schemaRef("UserSession"),
      user: schemaRef("PublicUser"),
      serverAdmin: { type: "boolean" },
      invite: schemaRef("CampaignInvite"),
      membership: schemaRef("CampaignMember"),
      campaign: schemaRef("Campaign"),
    },
  },
  InvitePreviewResponse: {
    type: "object",
    additionalProperties: false,
    required: ["invite", "campaign", "expectedUpdatedAt"],
    properties: {
      invite: schemaRef("CampaignInvite"),
      campaign: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "description"],
        properties: { id: idSchema, name: stringSchema, description: stringSchema },
      },
      expectedUpdatedAt: { type: "string", format: "date-time" },
    },
  },
  ScimMeta: {
    type: "object",
    additionalProperties: false,
    required: ["resourceType", "created", "lastModified", "version", "location"],
    properties: {
      resourceType: { type: "string", enum: ["User", "Group"] },
      created: { type: "string", format: "date-time" },
      lastModified: { type: "string", format: "date-time" },
      version: scimStrongEtagSchema,
      location: stringSchema,
    },
  },
  ScimEmail: {
    type: "object",
    additionalProperties: false,
    required: ["value"],
    properties: {
      value: { type: "string", format: "email" },
      primary: { type: "boolean" },
      type: stringSchema,
    },
  },
  ScimUserName: {
    type: "object",
    additionalProperties: false,
    properties: {
      formatted: nullableStringSchema,
      givenName: nullableStringSchema,
      familyName: nullableStringSchema,
    },
  },
  ScimUser: {
    type: "object",
    additionalProperties: true,
    required: [
      "schemas",
      "id",
      "userName",
      "displayName",
      "active",
      "emails",
      "meta",
    ],
    properties: {
      schemas: arrayOf(stringSchema),
      id: idSchema,
      externalId: stringSchema,
      userName: stringSchema,
      displayName: stringSchema,
      name: schemaRef("ScimUserName"),
      active: { type: "boolean" },
      emails: arrayOf(schemaRef("ScimEmail")),
      meta: schemaRef("ScimMeta"),
    },
  },
  ScimUserInput: {
    type: "object",
    additionalProperties: true,
    properties: {
      userName: nullableStringSchema,
      externalId: nullableStringSchema,
      displayName: nullableStringSchema,
      name: { anyOf: [schemaRef("ScimUserName"), { type: "null" }] },
      emails: arrayOf(schemaRef("ScimEmail")),
      active: { type: "boolean" },
    },
  },
  ScimMember: {
    type: "object",
    additionalProperties: false,
    required: ["value"],
    properties: {
      value: idSchema,
      $ref: stringSchema,
      display: stringSchema,
    },
  },
  ScimGroup: {
    type: "object",
    additionalProperties: true,
    required: ["schemas", "id", "displayName", "members", "meta"],
    properties: {
      schemas: arrayOf(stringSchema),
      id: idSchema,
      externalId: stringSchema,
      displayName: stringSchema,
      members: arrayOf(schemaRef("ScimMember")),
      meta: schemaRef("ScimMeta"),
    },
  },
  ScimGroupInput: {
    type: "object",
    additionalProperties: true,
    properties: {
      displayName: stringSchema,
      externalId: stringSchema,
      members: arrayOf(schemaRef("ScimMember")),
    },
  },
  ScimPatchOperation: {
    type: "object",
    additionalProperties: true,
    required: ["op"],
    properties: {
      op: {
        type: "string",
        enum: ["add", "replace", "remove", "Add", "Replace", "Remove"],
      },
      path: stringSchema,
      value: {},
    },
  },
  ScimPatchRequest: {
    type: "object",
    additionalProperties: true,
    required: ["Operations"],
    properties: {
      schemas: arrayOf(stringSchema),
      Operations: arrayOf(schemaRef("ScimPatchOperation")),
    },
  },
  ScimUserListResponse: {
    type: "object",
    additionalProperties: false,
    required: [
      "schemas",
      "totalResults",
      "startIndex",
      "itemsPerPage",
      "Resources",
    ],
    properties: {
      schemas: arrayOf(stringSchema),
      totalResults: { type: "integer", minimum: 0 },
      startIndex: { type: "integer", minimum: 1 },
      itemsPerPage: { type: "integer", minimum: 0 },
      Resources: arrayOf(schemaRef("ScimUser")),
    },
  },
  ScimGroupListResponse: {
    type: "object",
    additionalProperties: false,
    required: [
      "schemas",
      "totalResults",
      "startIndex",
      "itemsPerPage",
      "Resources",
    ],
    properties: {
      schemas: arrayOf(stringSchema),
      totalResults: { type: "integer", minimum: 0 },
      startIndex: { type: "integer", minimum: 1 },
      itemsPerPage: { type: "integer", minimum: 0 },
      Resources: arrayOf(schemaRef("ScimGroup")),
    },
  },
  ScimServiceProviderConfig: {
    type: "object",
    additionalProperties: true,
    required: [
      "schemas",
      "patch",
      "bulk",
      "filter",
      "changePassword",
      "sort",
      "etag",
      "authenticationSchemes",
    ],
    properties: {
      schemas: arrayOf(stringSchema),
      patch: {
        type: "object",
        additionalProperties: false,
        required: ["supported"],
        properties: { supported: { type: "boolean" } },
      },
      bulk: {
        type: "object",
        additionalProperties: false,
        required: ["supported", "maxOperations", "maxPayloadSize"],
        properties: {
          supported: { type: "boolean" },
          maxOperations: { type: "integer", minimum: 0 },
          maxPayloadSize: { type: "integer", minimum: 0 },
        },
      },
      filter: {
        type: "object",
        additionalProperties: false,
        required: ["supported", "maxResults"],
        properties: {
          supported: { type: "boolean" },
          maxResults: { type: "integer", minimum: 0 },
        },
      },
      changePassword: {
        type: "object",
        additionalProperties: false,
        required: ["supported"],
        properties: { supported: { type: "boolean" } },
      },
      sort: {
        type: "object",
        additionalProperties: false,
        required: ["supported"],
        properties: { supported: { type: "boolean" } },
      },
      etag: {
        type: "object",
        additionalProperties: false,
        required: ["supported"],
        properties: { supported: { type: "boolean", const: true } },
      },
      authenticationSchemes: arrayOf({
        type: "object",
        additionalProperties: true,
        required: ["type", "name"],
        properties: {
          type: stringSchema,
          name: stringSchema,
          primary: { type: "boolean" },
        },
      }),
    },
  },
  ScimError: {
    type: "object",
    additionalProperties: false,
    required: ["schemas", "status", "detail"],
    properties: {
      scimType: stringSchema,
      schemas: arrayOf(stringSchema),
      status: stringSchema,
      detail: stringSchema,
    },
  },
  AdminScimGroupSnapshot: {
    type: "object",
    additionalProperties: false,
    required: ["id", "displayName", "memberUserIds", "updatedAt"],
    properties: {
      id: idSchema,
      displayName: stringSchema,
      externalId: stringSchema,
      memberUserIds: arrayOf(idSchema),
      updatedAt: dateTimeSchema,
    },
  },
  AdminScimGroupRoleMapping: {
    type: "object",
    additionalProperties: false,
    required: ["id", "campaignId", "role", "createdAt", "updatedAt", "targetSetHash"],
    properties: {
      ...idTimestampProperties,
      groupId: idSchema,
      groupExternalId: stringSchema,
      groupDisplayName: stringSchema,
      campaignId: idSchema,
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      group: schemaRef("AdminScimGroupSnapshot"),
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminScimGroupRoleMappingInput: {
    type: "object",
    additionalProperties: false,
    required: ["campaignId", "role", "preparedTargetSetHash"],
    properties: {
      groupId: idSchema,
      groupExternalId: stringSchema,
      groupDisplayName: stringSchema,
      campaignId: idSchema,
      role: {
        type: "string",
        enum: ["gm", "assistant_gm", "player", "observer"],
      },
      preparedTargetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminScimGroupRoleMappingSelection: {
    type: "object",
    additionalProperties: false,
    required: ["campaignId", "role"],
    properties: {
      groupId: idSchema,
      groupExternalId: stringSchema,
      groupDisplayName: stringSchema,
      campaignId: idSchema,
      role: { type: "string", enum: ["gm", "assistant_gm", "player", "observer"] },
    },
  },
  AdminScimGroupRoleMappingPreview: {
    type: "object",
    additionalProperties: false,
    required: ["selection", "memberCount", "affectedCampaignMembershipCount", "targetSetHash"],
    properties: {
      selection: schemaRef("AdminScimGroupRoleMappingSelection"),
      group: schemaRef("AdminScimGroupSnapshot"),
      memberCount: { type: "integer", minimum: 0 },
      affectedCampaignMembershipCount: { type: "integer", minimum: 0 },
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminScimGroupRoleMappingDeleteRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUpdatedAt", "preparedTargetSetHash"],
    properties: {
      expectedUpdatedAt: dateTimeSchema,
      preparedTargetSetHash: operatorTargetSetHashSchema,
    },
  },
  ScimGroupRoleSyncResult: {
    type: "object",
    additionalProperties: false,
    required: [
      "matchedGroups",
      "createdMemberships",
      "updatedMemberships",
      "removedMemberships",
      "preservedManualMemberships",
    ],
    properties: {
      matchedGroups: { type: "integer", minimum: 0 },
      createdMemberships: { type: "integer", minimum: 0 },
      updatedMemberships: { type: "integer", minimum: 0 },
      removedMemberships: { type: "integer", minimum: 0 },
      preservedManualMemberships: { type: "integer", minimum: 0 },
    },
  },
  AdminScimGroupRoleMappingCreateResponse: {
    type: "object",
    additionalProperties: false,
    required: ["mapping", "sync"],
    properties: {
      mapping: schemaRef("AdminScimGroupRoleMapping"),
      sync: schemaRef("ScimGroupRoleSyncResult"),
    },
  },
  AdminScimGroupRoleMappingDeleteResponse: {
    type: "object",
    additionalProperties: false,
    required: ["removedMemberships"],
    properties: {
      removedMemberships: { type: "integer", minimum: 0 },
    },
  },
  AdminUser: {
    allOf: [
      schemaRef("PublicUser"),
      {
        type: "object",
        additionalProperties: true,
        required: [
          "disabled",
          "membershipCount",
          "identityCount",
          "sessionCount",
        ],
        properties: {
          disabled: { type: "boolean" },
          disabledReason: stringSchema,
          disabledAt: { type: "string", format: "date-time" },
          disabledByUserId: idSchema,
          passwordResetRequired: { type: "boolean" },
          membershipCount: { type: "integer", minimum: 0 },
          identityCount: { type: "integer", minimum: 0 },
          sessionCount: { type: "integer", minimum: 0 },
        },
      },
    ],
  },
  AdminUserPatchRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUpdatedAt"],
    properties: {
      expectedUpdatedAt: dateTimeSchema,
      displayName: { type: "string", minLength: 1, maxLength: 80 },
      email: { anyOf: [{ type: "string", format: "email" }, { type: "null" }] },
      disabled: { type: "boolean" },
      disabledReason: stringSchema,
      passwordResetRequired: { type: "boolean" },
    },
  },
  PublicPasswordResetToken: {
    type: "object",
    additionalProperties: false,
    required: ["id", "userId", "email", "expiresAt", "createdAt", "updatedAt"],
    properties: {
      ...idTimestampProperties,
      userId: idSchema,
      email: { type: "string", format: "email" },
      expiresAt: { type: "string", format: "date-time" },
      usedAt: { type: "string", format: "date-time" },
      requestedByUserId: idSchema,
    },
  },
  EmailOutboxMessage: {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "to",
      "subject",
      "text",
      "status",
      "provider",
      "createdAt",
      "updatedAt",
    ],
    properties: {
      ...idTimestampProperties,
      deliveryId: { type: "string", minLength: 1, maxLength: 160 },
      deliveryAttempts: { type: "integer", minimum: 0 },
      lastDeliveryAttemptAt: dateTimeSchema,
      to: { type: "string", format: "email" },
      subject: stringSchema,
      text: stringSchema,
      html: stringSchema,
      status: { type: "string", enum: ["pending", "delivered", "failed"] },
      provider: { type: "string", enum: ["outbox", "webhook"] },
      sentAt: { type: "string", format: "date-time" },
      error: stringSchema,
      metadata: { type: "object", additionalProperties: { type: "string" } },
    },
  },
  AdminUserPasswordResetRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUpdatedAt"],
    properties: {
      expectedUpdatedAt: dateTimeSchema,
      returnTo: stringSchema,
    },
  },
  AdminUserPasswordResetResponse: {
    type: "object",
    additionalProperties: false,
    required: ["reset", "email"],
    properties: {
      reset: schemaRef("PublicPasswordResetToken"),
      email: schemaRef("EmailOutboxMessage"),
    },
  },
  AdminPasswordResetPruneRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      dryRun: { type: "boolean" },
      includeExpired: { type: "boolean" },
      includeUsed: { type: "boolean" },
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminPasswordResetPruneResult: {
    type: "object",
    additionalProperties: false,
    required: [
      "generatedAt",
      "dryRun",
      "targetSetHash",
      "includeExpired",
      "includeUsed",
      "matched",
      "pruned",
      "activeRemaining",
      "expiredRemaining",
      "usedRemaining",
      "resets",
    ],
    properties: {
      generatedAt: dateTimeSchema,
      dryRun: { type: "boolean" },
      targetSetHash: operatorTargetSetHashSchema,
      includeExpired: { type: "boolean" },
      includeUsed: { type: "boolean" },
      matched: { type: "integer", minimum: 0 },
      pruned: { type: "integer", minimum: 0 },
      activeRemaining: { type: "integer", minimum: 0 },
      expiredRemaining: { type: "integer", minimum: 0 },
      usedRemaining: { type: "integer", minimum: 0 },
      resets: arrayOf(schemaRef("PublicPasswordResetToken")),
    },
  },
  AdminSession: {
    allOf: [
      schemaRef("UserSession"),
      {
        type: "object",
        additionalProperties: true,
        required: ["user"],
        properties: {
          user: schemaRef("PublicUser"),
        },
      },
    ],
  },
  AdminSessionRevokeResponse: {
    type: "object",
    additionalProperties: false,
    required: ["generatedAt", "userId", "targetSetHash", "revoked", "sessions"],
    properties: {
      generatedAt: dateTimeSchema,
      userId: idSchema,
      targetSetHash: operatorTargetSetHashSchema,
      revoked: { type: "integer", minimum: 0 },
      sessions: arrayOf(schemaRef("UserSession")),
    },
  },
  AdminUserSessionRevocationPlan: {
    type: "object",
    additionalProperties: false,
    required: ["generatedAt", "userId", "targetSetHash", "matched", "sessions"],
    properties: {
      generatedAt: dateTimeSchema,
      userId: idSchema,
      targetSetHash: operatorTargetSetHashSchema,
      matched: { type: "integer", minimum: 0 },
      sessions: arrayOf(schemaRef("UserSession")),
    },
  },
  AdminUserSessionRevokeRequest: {
    type: "object",
    additionalProperties: false,
    required: ["targetSetHash"],
    properties: {
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminSessionPruneRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      dryRun: { type: "boolean" },
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminSessionRevokeRequest: {
    type: "object",
    additionalProperties: false,
    required: ["expectedUpdatedAt"],
    properties: {
      expectedUpdatedAt: dateTimeSchema,
    },
  },
  AdminSessionPruneResult: {
    type: "object",
    additionalProperties: false,
    required: [
      "generatedAt",
      "dryRun",
      "targetSetHash",
      "matched",
      "pruned",
      "activeRemaining",
      "expiredRemaining",
      "sessions",
    ],
    properties: {
      generatedAt: { type: "string", format: "date-time" },
      dryRun: { type: "boolean" },
      targetSetHash: operatorTargetSetHashSchema,
      matched: { type: "integer", minimum: 0 },
      pruned: { type: "integer", minimum: 0 },
      activeRemaining: { type: "integer", minimum: 0 },
      expiredRemaining: { type: "integer", minimum: 0 },
      sessions: arrayOf(schemaRef("UserSession")),
    },
  },
  AdminSessionRiskReason: {
    type: "string",
    enum: ["expired", "stale", "disabled_user", "unknown_user"],
  },
  AdminSessionRiskItem: {
    type: "object",
    additionalProperties: false,
    required: ["session", "user", "reasons", "expiresInMs"],
    properties: {
      session: schemaRef("UserSession"),
      user: {
        anyOf: [
          schemaRef("PublicUser"),
          {
            type: "object",
            additionalProperties: true,
            required: ["id", "displayName"],
            properties: {
              id: idSchema,
              displayName: stringSchema,
            },
          },
        ],
      },
      reasons: arrayOf(schemaRef("AdminSessionRiskReason")),
      lastSeenAgeDays: { type: "integer", minimum: 0 },
      expiresInMs: { type: "integer" },
    },
  },
  AdminSessionRiskReport: {
    type: "object",
    additionalProperties: false,
    required: ["generatedAt", "staleDays", "totals", "sessions"],
    properties: {
      generatedAt: { type: "string", format: "date-time" },
      staleDays: { type: "integer", minimum: 1, maximum: 365 },
      totals: {
        type: "object",
        additionalProperties: false,
        required: [
          "totalSessionCount",
          "activeSessionCount",
          "expiredSessionCount",
          "staleSessionCount",
          "disabledUserSessionCount",
          "unknownUserSessionCount",
          "riskSessionCount",
        ],
        properties: {
          totalSessionCount: { type: "integer", minimum: 0 },
          activeSessionCount: { type: "integer", minimum: 0 },
          expiredSessionCount: { type: "integer", minimum: 0 },
          staleSessionCount: { type: "integer", minimum: 0 },
          disabledUserSessionCount: { type: "integer", minimum: 0 },
          unknownUserSessionCount: { type: "integer", minimum: 0 },
          riskSessionCount: { type: "integer", minimum: 0 },
        },
      },
      sessions: arrayOf(schemaRef("AdminSessionRiskItem")),
    },
  },
  AdminSessionRiskRevokeRequest: {
    type: "object",
    additionalProperties: false,
    properties: {
      staleDays: { type: "integer", minimum: 1, maximum: 365 },
      dryRun: { type: "boolean" },
      reasons: arrayOf(schemaRef("AdminSessionRiskReason")),
      targetSetHash: operatorTargetSetHashSchema,
    },
  },
  AdminSessionRiskRevokeItem: {
    type: "object",
    additionalProperties: false,
    required: ["session", "user", "reasons"],
    properties: {
      session: schemaRef("UserSession"),
      user: {
        anyOf: [
          schemaRef("PublicUser"),
          {
            type: "object",
            additionalProperties: true,
            required: ["id", "displayName"],
            properties: {
              id: idSchema,
              displayName: stringSchema,
            },
          },
        ],
      },
      reasons: arrayOf(schemaRef("AdminSessionRiskReason")),
    },
  },
  AdminSessionRiskRevokeResult: {
    type: "object",
    additionalProperties: false,
    required: [
      "generatedAt",
      "staleDays",
      "dryRun",
      "targetSetHash",
      "reasons",
      "matched",
      "revoked",
      "remainingRiskSessionCount",
      "sessions",
    ],
    properties: {
      generatedAt: { type: "string", format: "date-time" },
      staleDays: { type: "integer", minimum: 1, maximum: 365 },
      dryRun: { type: "boolean" },
      targetSetHash: operatorTargetSetHashSchema,
      reasons: arrayOf(schemaRef("AdminSessionRiskReason")),
      matched: { type: "integer", minimum: 0 },
      revoked: { type: "integer", minimum: 0 },
      remainingRiskSessionCount: { type: "integer", minimum: 0 },
      sessions: arrayOf(schemaRef("AdminSessionRiskRevokeItem")),
    },
  }
} as const;
