import { emptyState, type EngineState } from "@open-tabletop/core";
import { aiToolErrorCode } from "./ai-tool-results.js";
import { deepFreeze } from "./app-values.js";

// Keep a stable point-in-time view across awaits. Only copy data read by tools
// or their permission/visibility helpers, never the full installation or its
// recovery ledgers. Each tool must still apply its own audience checks.
export function aiToolStateSnapshot(state: EngineState, campaignId: string, userId: string): EngineState {
  const inCampaign = (item: { campaignId?: string }) => item.campaignId === campaignId;
  const campaigns = state.campaigns.filter((campaign) => campaign.id === campaignId);
  const organizationId = campaigns[0]?.organizationId;
  const organizationMembers = state.organizationMembers.filter((member) => member.organizationId === organizationId);
  // read_account reports the caller's memberships across campaigns.
  const members = state.members.filter((member) => inCampaign(member) || member.userId === userId);
  const chat = state.chat.filter(inCampaign);
  const userIds = new Set([
    userId, ...members.map((member) => member.userId), ...organizationMembers.map((member) => member.userId),
    ...chat.map((message) => message.userId)
  ]);
  const scenes = state.scenes.filter(inCampaign).map(({ sceneEditHistory, fogHistory, annotationHistory, activationHistory, ...scene }) => scene);
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const aiThreads = state.aiThreads.filter(inCampaign).map(({ prompt, assistantMessage, citations, advertisedTools, ...thread }) => thread);
  const threadIds = new Set(aiThreads.map((thread) => thread.id));
  const permissionGrants = state.permissionGrants.filter(inCampaign);
  const pluginIds = new Set(permissionGrants.filter((grant) => grant.subjectType === "plugin").map((grant) => grant.subjectId));
  const view: EngineState = {
    ...emptyState(),
    campaigns, members, organizationMembers, scenes, chat, aiThreads, permissionGrants,
    organizations: state.organizations.filter((organization) => organization.id === organizationId),
    users: state.users.filter((user) => userIds.has(user.id)).map(({ passwordHash, mfa, scim, ...user }) =>
      user.id === userId
        ? { ...user, mfa: mfa && { totpEnabledAt: mfa.totpEnabledAt, recoveryCodeHashes: mfa.recoveryCodeHashes?.map(() => "") } }
        : { id: user.id, displayName: user.displayName, createdAt: user.createdAt, updatedAt: user.updatedAt }),
    sessions: state.sessions.filter((session) => session.userId === userId).map(({ mcpGrants, mcpAuthorizations, ...session }) => ({ ...session, tokenHash: "" })),
    identities: state.identities.filter((identity) => identity.userId === userId),
    invites: state.invites.filter(inCampaign).map((invite) => ({ ...invite, tokenHash: "" })),
    worlds: state.worlds.filter(inCampaign),
    actors: state.actors.filter(inCampaign),
    assets: state.assets.filter(inCampaign),
    tokens: state.tokens.filter((token) => sceneIds.has(token.sceneId)),
    tokenFaceSets: state.tokenFaceSets.filter(inCampaign),
    items: state.items.filter(inCampaign),
    calculationOverrides: state.calculationOverrides.filter(inCampaign),
    journals: state.journals.filter(inCampaign).map(({ revisions, ...journal }) => journal),
    handouts: state.handouts.filter(inCampaign),
    sceneMemories: state.sceneMemories.filter(inCampaign),
    rolls: state.rolls.filter(inCampaign),
    diceMacros: state.diceMacros.filter(inCampaign),
    encounters: state.encounters.filter(inCampaign),
    campaignSessions: state.campaignSessions.filter(inCampaign),
    combats: state.combats.filter(inCampaign),
    proposals: state.proposals.filter(inCampaign),
    contentImports: state.contentImports.filter(inCampaign),
    fogPresets: state.fogPresets.filter(inCampaign),
    aiEvaluations: state.aiEvaluations.filter(inCampaign),
    aiMemory: state.aiMemory.filter(inCampaign),
    aiToolCalls: state.aiToolCalls.filter((call) => threadIds.has(call.threadId))
      .map((call) => ({ ...call, input: undefined, output: { error: aiToolErrorCode(call.output) } })),
    pluginReviews: state.pluginReviews.filter((review) => pluginIds.has(review.pluginId)),
    pluginStorage: state.pluginStorage.filter((entry) => inCampaign(entry) && pluginIds.has(entry.pluginId)),
    systemInstallations: state.systemInstallations
  };
  return deepFreeze(structuredClone(view));
}
