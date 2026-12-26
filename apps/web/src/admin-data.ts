
export type CampaignPermissionTemplateId = "standard" | "player_authoring" | "ai_assisted" | "assistant_ops";


export const campaignPermissionTemplates: Array<{ id: CampaignPermissionTemplateId; label: string; description: string }> = [
  { id: "standard", label: "Standard table", description: "Role defaults only; players can play assigned characters without prep permissions." },
  { id: "player_authoring", label: "Player authoring", description: "Players can create actors, journal entries, and tokens for collaborative prep." },
  { id: "ai_assisted", label: "AI-assisted players", description: "Players keep standard play rights and can draft AI proposals for GM review." },
  { id: "assistant_ops", label: "Assistant GM ops", description: "Assistant GMs gain moderation and plugin setup permissions for shared administration." }
];
