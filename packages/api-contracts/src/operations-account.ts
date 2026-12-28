import {
  arrayOf, dateTimeSchema, idempotencyKeyParameter, jsonRequestBody, jsonResponse, type OpenApiOperation, looseObjectSchema, requiredInviteKeyParameter, schemaRef,
  sessionCookieResponseHeaders, stringSchema,
} from "./openapi-helpers.js";

export const accountOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/openapi.json": {
    responses: {
      "200": jsonResponse(
        "Generated OpenAPI 3.1 contract document",
        schemaRef("OpenApiDocument"),
      ),
    },
  },
  "GET /api/v1/health": {
    responses: {
      "200": jsonResponse("API health status", schemaRef("HealthStatus")),
      "503": jsonResponse("API readiness configuration is incomplete", schemaRef("HealthStatus")),
    },
  },
  "GET /.well-known/oauth-protected-resource/api/v1/mcp": {
    responses: { "200": jsonResponse("RFC 9728 MCP resource metadata", looseObjectSchema) },
  },
  "GET /.well-known/oauth-authorization-server": {
    responses: { "200": jsonResponse("RFC 8414 OAuth authorization server metadata", looseObjectSchema) },
  },
  "POST /api/v1/auth/mcp/register": {
    requestBody: jsonRequestBody(looseObjectSchema),
    responses: { "201": jsonResponse("Public client for a registered callback URI", looseObjectSchema) },
  },
  "POST /api/v1/auth/mcp/authorize": {
    requestBody: jsonRequestBody(schemaRef("McpConsentRequest")),
    responses: { "200": jsonResponse("Review the consent or follow the approved redirect", {
      oneOf: [schemaRef("McpConsentPreview"), { type: "object", required: ["redirect"], properties: { redirect: stringSchema } }],
    }) },
  },
  "POST /api/v1/auth/mcp/token": {
    requestBody: { required: true, content: { "application/x-www-form-urlencoded": { schema: {
      type: "object", required: ["grant_type", "client_id", "code", "redirect_uri", "code_verifier", "resource"],
      properties: {
        grant_type: { type: "string", enum: ["authorization_code"] }, client_id: stringSchema,
        code: stringSchema, redirect_uri: stringSchema, code_verifier: stringSchema, resource: stringSchema,
      },
    } } } },
    responses: { "200": jsonResponse("Session-bound OAuth bearer", {
      type: "object", required: ["access_token", "token_type", "expires_in", "scope"],
      properties: { access_token: stringSchema, token_type: stringSchema, expires_in: { type: "integer" }, scope: stringSchema },
    }) },
  },
  "GET /api/v1/auth/mcp-grants": {
    responses: { "200": jsonResponse("Active MCP grants owned by this user", arrayOf(schemaRef("McpGrant"))) },
  },
  "POST /api/v1/auth/mcp-grants": {
    requestBody: jsonRequestBody(schemaRef("McpGrantRequest")),
    responses: { "201": jsonResponse("MCP grant with one-time bearer token", schemaRef("McpGrantCreated")) },
  },
  "DELETE /api/v1/auth/mcp-grants/{grantId}": {
    responses: { "200": jsonResponse("Revoked MCP grant", schemaRef("McpGrant")) },
  },
  "GET /api/v1/mcp": {
    responses: { "405": { description: "Stateless transport. Send JSON-RPC messages via POST." } },
  },
  "POST /api/v1/mcp": {
    requestBody: jsonRequestBody(schemaRef("McpJsonRpcRequest")),
    responses: {
      "202": { description: "MCP initialization notification accepted without a JSON-RPC response" },
      "200": jsonResponse(
        "MCP JSON-RPC response",
        schemaRef("McpJsonRpcResponse"),
      ),
    },
  },
  "GET /api/v1/agent/board-captures/{captureHandle}": {
    parameters: [
      {
        name: "token",
        in: "query",
        required: true,
        schema: { type: "string" },
        description: "Short-lived capture token",
      },
    ],
    responses: {
      "200": {
        description: "Short-lived board screenshot PNG",
        content: {
          "image/png": { schema: { type: "string", format: "binary" } },
        },
      },
      "404": jsonResponse("Capture not found", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/agent/board-captures/{captureHandle}": {
    requestBody: jsonRequestBody(schemaRef("BoardCaptureSubmitRequest")),
    responses: {
      "200": jsonResponse(
        "Board capture result",
        schemaRef("BoardCaptureResult"),
      ),
      "404": jsonResponse(
        "Capture request not found",
        schemaRef("ErrorResponse"),
      ),
    },
  },
  "GET /api/v1/auth/bootstrap": {
    responses: {
      "200": jsonResponse(
        "First-run owner bootstrap posture",
        schemaRef("BootstrapStatus"),
      ),
    },
  },
  "POST /api/v1/auth/bootstrap": {
    requestBody: jsonRequestBody(schemaRef("BootstrapOwnerRequest")),
    responses: {
      "200": jsonResponse(
        "Created first owner, starter campaign, scene, and authenticated session",
        schemaRef("LoginResponse"),
      ),
    },
  },
  "POST /api/v1/auth/login": {
    requestBody: jsonRequestBody(schemaRef("LoginRequest")),
    responses: {
      "200": jsonResponse(
        "Authenticated session and user memberships",
        schemaRef("LoginResponse"),
      ),
    },
  },
  "POST /api/v1/auth/session/upgrade-cookie": {
    description:
      "Creates a short-lived cookie-authenticated child session from an existing legacy browser bearer. The bearer parent remains valid until a child is confirmed.",
    security: [{ BearerAuth: [] }],
    requestBody: jsonRequestBody(schemaRef("SessionCookieUpgradeRequest")),
    responses: {
      "200": {
        ...jsonResponse(
          "Created a pending cookie child without revoking the legacy bearer parent",
          schemaRef("SessionCookieUpgradeResponse"),
        ),
        headers: sessionCookieResponseHeaders("cookie-pending-revocation"),
      },
      "400": jsonResponse(
        "The required expectedUserId is missing or invalid",
        schemaRef("ErrorResponse"),
      ),
      "401": jsonResponse(
        "The legacy bearer is missing, expired, already a cookie child, or belongs to another user",
        schemaRef("ErrorResponse"),
      ),
      "429": {
        ...jsonResponse(
          "Four unexpired cookie children already await confirmation for this bearer parent",
          schemaRef("ErrorResponse"),
        ),
        headers: {
          "Retry-After": {
            description: "Seconds until the caller should retry after pending children expire.",
            schema: { type: "string" },
          },
        },
      },
    },
  },
  "POST /api/v1/auth/session/upgrade-cookie/confirm": {
    description:
      "Confirms the pending cookie child, restores its parent session lifetime, and atomically revokes the legacy bearer parent plus every pending sibling.",
    security: [{ SessionCookie: [] }],
    requestBody: jsonRequestBody(schemaRef("SessionCookieUpgradeConfirmRequest")),
    responses: {
      "200": {
        ...jsonResponse(
          "Promoted the cookie child and revoked the legacy bearer session family",
          schemaRef("SessionCookieUpgradeConfirmResponse"),
        ),
        headers: sessionCookieResponseHeaders("cookie"),
      },
      "400": jsonResponse(
        "The required expectedUserId is missing or invalid",
        schemaRef("ErrorResponse"),
      ),
      "401": jsonResponse(
        "The cookie child is missing, expired, unbound, or belongs to another user",
        schemaRef("ErrorResponse"),
      ),
      "403": jsonResponse(
        "Cookie-authenticated confirmation lacks valid same-origin evidence",
        schemaRef("ErrorResponse"),
      ),
    },
  },
  "POST /api/v1/auth/register": {
    requestBody: jsonRequestBody(schemaRef("RegisterRequest")),
    responses: {
      "200": jsonResponse(
        "Registered password user and authenticated session",
        schemaRef("LoginResponse"),
      ),
    },
  },
  "POST /api/v1/auth/logout": {
    responses: {
      "200": jsonResponse(
        "Revoked the current bearer session",
        schemaRef("OkResponse"),
      ),
    },
  },
  "POST /api/v1/auth/password-reset/request": {
    requestBody: jsonRequestBody(schemaRef("PasswordResetRequest")),
    responses: {
      "200": jsonResponse(
        "Accepted password reset request without account enumeration",
        schemaRef("OkResponse"),
      ),
    },
  },
  "POST /api/v1/auth/password-reset/confirm": {
    requestBody: jsonRequestBody(schemaRef("PasswordResetConfirmRequest")),
    responses: {
      "401": jsonResponse("Invalid reset token, or a fresh MFA or recovery code is required", schemaRef("ErrorResponse")),
      "200": jsonResponse(
        "Confirmed password reset and created authenticated session",
        schemaRef("LoginResponse"),
      ),
    },
  },
  "POST /api/v1/auth/password/change": {
    requestBody: jsonRequestBody(schemaRef("PasswordChangeRequest")),
    responses: {
      "200": jsonResponse(
        "Changed password and rotated authenticated session",
        schemaRef("LoginResponse"),
      ),
    },
  },
  "GET /api/v1/auth/mfa": {
    responses: {
      "200": jsonResponse(
        "Current user MFA posture",
        schemaRef("PublicMfaInfo"),
      ),
    },
  },
  "POST /api/v1/auth/mfa/totp/enroll": {
    requestBody: jsonRequestBody(schemaRef("MfaTotpEnrollRequest")),
    responses: {
      "200": jsonResponse(
        "Created pending TOTP enrollment secret",
        schemaRef("MfaTotpEnrollResponse"),
      ),
    },
  },
  "POST /api/v1/auth/mfa/totp/confirm": {
    requestBody: jsonRequestBody(schemaRef("MfaTotpConfirmRequest")),
    responses: {
      "200": jsonResponse(
        "Confirmed TOTP enrollment and returned recovery codes",
        schemaRef("MfaTotpConfirmResponse"),
      ),
    },
  },
  "DELETE /api/v1/auth/mfa/totp": {
    requestBody: jsonRequestBody(schemaRef("MfaTotpDisableRequest")),
    responses: {
      "200": jsonResponse(
        "Disabled TOTP MFA for the current user",
        schemaRef("MfaTotpDisableResponse"),
      ),
    },
  },
  "GET /api/v1/auth/sessions": {
    responses: {
      "200": jsonResponse(
        "Current user's active sessions",
        arrayOf(schemaRef("UserSession")),
      ),
    },
  },
  "DELETE /api/v1/auth/sessions/{sessionId}": {
    responses: {
      "200": jsonResponse(
        "Revoked one current-user session",
        schemaRef("OkResponse"),
      ),
    },
  },
  "GET /api/v1/auth/oidc/config": {
    responses: {
      "200": jsonResponse(
        "Public OIDC sign-in configuration",
        schemaRef("OidcPublicConfig"),
      ),
    },
  },
  "POST /api/v1/auth/oidc/start": {
    requestBody: jsonRequestBody(schemaRef("OidcStartRequest")),
    responses: {
      "200": jsonResponse(
        "Created OIDC authorization request",
        schemaRef("OidcStartResponse"),
      ),
    },
  },
  "GET /api/v1/auth/oidc/start": {
    parameters: [
      {
        name: "returnTo",
        in: "query",
        required: false,
        description:
          "Optional relative path to restore after the OIDC callback.",
        schema: stringSchema,
      },
    ],
    responses: {
      "302": {
        description:
          "Redirects the browser to the configured OIDC authorization endpoint.",
      },
    },
  },
  "GET /api/v1/auth/oidc/callback": {
    parameters: [
      {
        name: "code",
        in: "query",
        required: false,
        description: "Authorization code returned by the OIDC provider.",
        schema: stringSchema,
      },
      {
        name: "state",
        in: "query",
        required: false,
        description: "Opaque state token created by the OIDC start route.",
        schema: stringSchema,
      },
      {
        name: "error",
        in: "query",
        required: false,
        description: "Provider error code when authorization fails.",
        schema: stringSchema,
      },
      {
        name: "error_description",
        in: "query",
        required: false,
        description: "Provider error description when authorization fails.",
        schema: stringSchema,
      },
    ],
    responses: {
      "200": jsonResponse(
        "Authenticated OIDC callback result when no browser redirect is requested",
        schemaRef("OidcCallbackResponse"),
      ),
    },
  },
  "GET /api/v1/auth/session": {
    parameters: [{
      name: "include",
      in: "query",
      required: false,
      schema: { type: "string", enum: ["workspace"] },
      description: "Include visible campaigns and members of the active organization, plus invitations for workspace managers.",
    }],
    responses: {
      "200": jsonResponse(
        "Current authenticated user session",
        schemaRef("SessionInfo"),
      ),
    },
  },
  "GET /api/v1/auth/profile": {
    responses: { "200": jsonResponse("Authenticated user's persisted profile and preferences", schemaRef("UserProfileResponse")) },
  },
  "PATCH /api/v1/auth/profile": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("UserProfilePatchRequest")),
    responses: {
      "200": jsonResponse("Updated authenticated user's profile", schemaRef("UserProfileResponse")),
      "409": jsonResponse("Profile revision conflict", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/organizations": {
    responses: {
      "200": jsonResponse(
        "Organization workspaces accessible to the current user",
        arrayOf(schemaRef("OrganizationWorkspaceInfo")),
      ),
    },
  },
  "POST /api/v1/organizations": {
    requestBody: jsonRequestBody(schemaRef("OrganizationCreateRequest")),
    responses: {
      "201": jsonResponse(
        "Created organization workspace and selected it for the current bearer session",
        schemaRef("OrganizationSwitchResponse"),
      ),
    },
  },
  "PATCH /api/v1/organization/session": {
    requestBody: jsonRequestBody(schemaRef("OrganizationSwitchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated active organization for the current bearer session",
        schemaRef("OrganizationSwitchResponse"),
      ),
    },
  },
  "GET /api/v1/organization/workspace-defaults": {
    responses: {
      "200": jsonResponse(
        "Organization-wide campaign setup defaults for the current workspace",
        schemaRef("OrganizationWorkspace"),
      ),
    },
  },
  "PATCH /api/v1/organization/workspace-defaults": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(
      schemaRef("OrganizationWorkspaceDefaultsPatchRequest"),
    ),
    responses: {
      "200": jsonResponse(
        "Updated organization-wide campaign setup defaults",
        schemaRef("OrganizationWorkspace"),
      ),
    },
  },
  "GET /api/v1/organization/members": {
    responses: {
      "200": jsonResponse(
        "Current workspace organization members",
        arrayOf(schemaRef("OrganizationMember")),
      ),
    },
  },
  "POST /api/v1/organization/members": {
    requestBody: jsonRequestBody(schemaRef("OrganizationMemberCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Updated existing organization member",
        schemaRef("OrganizationMember"),
      ),
      "201": jsonResponse(
        "Added organization member",
        schemaRef("OrganizationMember"),
      ),
    },
  },
  "PATCH /api/v1/organization/members/{memberId}": {
    requestBody: jsonRequestBody(schemaRef("OrganizationMemberUpdateRequest")),
    responses: {
      "200": jsonResponse(
        "Updated organization member role",
        schemaRef("OrganizationMember"),
      ),
    },
  },
  "DELETE /api/v1/organization/members/{memberId}": {
    parameters: [
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema },
    ],
    responses: {
      "200": jsonResponse(
        "Removed organization member and campaign access",
        schemaRef("OrganizationMemberDeleteResponse"),
      ),
    },
  },
  "GET /api/v1/organization/invites": {
    responses: {
      "200": jsonResponse(
        "Current active organization invite roster",
        arrayOf(schemaRef("OrganizationInvite")),
      ),
    },
  },
  "POST /api/v1/organization/invites": {
    parameters: [requiredInviteKeyParameter],
    requestBody: jsonRequestBody(schemaRef("OrganizationInviteCreateRequest")),
    responses: {
      "201": jsonResponse(
        "Created invite metadata plus the one-time plaintext token for an active-organization campaign",
        schemaRef("CampaignInviteCreateResponse"),
      ),
    },
  }
};
