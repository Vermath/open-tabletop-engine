/** Request, response and parameter details for each operation. */
import type { OpenApiOperation } from "./openapi-helpers.js";
import { accountOperations } from "./operations-account.js";
import { adminOperations } from "./operations-admin.js";
import { aiPluginOperations } from "./operations-ai-plugin.js";
import { archiveContentOperations } from "./operations-archive-content.js";
import { campaignOperations } from "./operations-campaign.js";
import { sceneOperations } from "./operations-scene.js";
import { systemOperations } from "./operations-system.js";
import { tableOperations } from "./operations-table.js";

export const routeOperationOverrides: Record<string, Partial<OpenApiOperation>> = {
  ...accountOperations,
  ...adminOperations,
  ...campaignOperations,
  ...sceneOperations,
  ...tableOperations,
  ...aiPluginOperations,
  ...systemOperations,
  ...archiveContentOperations,
};
