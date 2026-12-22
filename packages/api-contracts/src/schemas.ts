/** Every named schema in the OpenAPI document. */
import { aiSchemas } from "./schemas-ai.js";
import { campaignContentSchemas } from "./schemas-campaign-content.js";
import { campaignSchemas } from "./schemas-campaign.js";
import { characterSchemas } from "./schemas-character.js";
import { combatSchemas } from "./schemas-combat.js";
import { identitySchemas } from "./schemas-identity.js";
import { operationsSchemas } from "./schemas-operations.js";
import { pluginSystemSchemas } from "./schemas-plugin-system.js";
import { sceneSchemas } from "./schemas-scene.js";
import { tableSchemas } from "./schemas-table.js";

export const componentSchemas = {
  ...identitySchemas,
  ...operationsSchemas,
  ...campaignSchemas,
  ...sceneSchemas,
  ...tableSchemas,
  ...combatSchemas,
  ...campaignContentSchemas,
  ...aiSchemas,
  ...pluginSystemSchemas,
  ...characterSchemas,
} as const;
