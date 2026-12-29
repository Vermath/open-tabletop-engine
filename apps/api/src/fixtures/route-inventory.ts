import { readFileSync } from "node:fs";

// One reviewed inventory for all source-based route contracts. Each pair gives
// the expected non-AI GET and mutation counts, including zero-route modules.
const inventory = {
  "app.ts": [5, 6],
  "mcp-routes.ts": [1, 1],
  "mcp-oauth-routes.ts": [2, 3],
  "mcp-grant-routes.ts": [1, 2],
  "account-routes.ts": [8, 15],
  "actor-roll-routes.ts": [0, 1],
  "actor-routes.ts": [4, 10],
  "actor-rules-routes.ts": [2, 6],
  "admin-ai-routes.ts": [0, 0],
  "admin-plugin-routes.ts": [2, 4],
  "ai-routes.ts": [0, 0],
  "asset-routes.ts": [3, 6],
  "campaign-member-routes.ts": [4, 6],
  "campaign-routes.ts": [8, 7],
  "combat-routes.ts": [2, 17],
  "character-art-routes.ts": [0, 2],
  "combat-turn.ts": [0, 1],
  "monster-pilot.ts": [0, 1],
  "content-import-routes.ts": [2, 5],
  "item-routes.ts": [2, 3],
  "organization-routes.ts": [4, 7],
  "proposal-routes.ts": [1, 5],
  "scene-routes.ts": [4, 9],
  "scene-tactical-routes.ts": [4, 21],
  "token-routes.ts": [1, 5],
  "strike-defense-routes.ts": [0, 1],
  "encounter-routes.ts": [3, 4],
  "actor-progression-routes.ts": [1, 3],
  "spell-preparation-routes.ts": [0, 2],
  "controlled-creature-routes.ts": [1, 5],
  "character-review-routes.ts": [1, 3],
  "character-management-routes.ts": [2, 2],
  "detection-routes.ts": [1, 1],
  "actor-condition-routes.ts": [0, 3],
  "actor-compendium-routes.ts": [0, 2],
  "compendium-routes.ts": [2, 4],
  "dnd-homebrew-routes.ts": [0, 2],
  "rulebook-routes.ts": [2, 5],
  "book-reading-routes.ts": [2, 4],
  "beyond-routes.ts": [2, 5],
  "character-plan-routes.ts": [0, 1],
  "character-routes.ts": [3, 4],
  "system-routes.ts": [3, 3],
  "admin-auth-routes.ts": [2, 1],
  "campaign-plugin-routes.ts": [5, 4],
  "encounter-reward-routes.ts": [0, 1],
  "dnd-loot-routes.ts": [0, 3],
  "dnd-inventory-routes.ts": [1, 7],
  "dnd-shop-routes.ts": [0, 3],
  "admin-system-routes.ts": [1, 0],
  "admin-audit-routes.ts": [1, 0],
  "admin-storage-routes.ts": [2, 3],
  "admin-job-routes.ts": [4, 7],
  "chat-routes.ts": [2, 4],
  "rollable-table-routes.ts": [1, 4],
  "dice-routes.ts": [3, 4],
  "handout-routes.ts": [2, 4],
  "journal-routes.ts": [4, 4],
  "campaign-world-routes.ts": [4, 10],
  "admin-asset-routes.ts": [2, 4],
  "admin-identity-routes.ts": [5, 9],
  "admin-retention-routes.ts": [1, 1],
  "archive-operations.ts": [0, 0],
  "asset-operations.ts": [0, 0],
  "audio-routes.ts": [1, 4],
  "calculation-override-routes.ts": [2, 2],
  "call-embed.ts": [1, 0],
  "campaign-session-routes.ts": [2, 5],
  "campaign-webhook-routes.ts": [2, 7],
  "card-deck-routes.ts": [1, 3],
  "compendium-placement-routes.ts": [0, 2],
  "dnd-monster-variant-routes.ts": [2, 6],
  "area-spell-routes.ts": [0, 1],
  "combat-zone-routes.ts": [0, 1],
  "opportunity-attack-routes.ts": [0, 1],
  "dice-fairness-routes.ts": [1, 1],
  "push-notification-routes.ts": [1, 3],
  "party-roll-routes.ts": [1, 2],
  "party-rest-routes.ts": [0, 1],
  "player-preview-routes.ts": [1, 0],
  "scene-delegation-routes.ts": [1, 1],
  "board-art-routes.ts": [0, 1],
  "scim-routes.ts": [7, 10],
  "table-display-routes.ts": [1, 0],
  "table-rules-routes.ts": [1, 1],
  "table-tools-routes.ts": [1, 1],
  "universal-vtt-import.ts": [0, 1],
  "page-clip-routes.ts": [0, 1],
  "library-copy-routes.ts": [1, 2],
} as const;

export const routeSources = Object.entries(inventory).map(([name, [reads, mutations]]) => ({
  name, reads, mutations, source: readFileSync(new URL("../" + name, import.meta.url), "utf8")
}));
export const appSource = routeSources.find(({ name }) => name === "app.ts")!.source;

export interface DeclaredRoute {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  sourceName: string;
  sourceIndex: number;
  handlerSource: string;
}

function extractRoutes(sourceName: string, source: string): DeclaredRoute[] {
  const matches = [...source.matchAll(/app\.(get|post|put|patch|delete)(?:<[\s\S]*?>)?\(\s*"([^"]+)"/g)];
  return matches.map((match, index) => {
    const sourceIndex = match.index!;
    const nextRoute = matches[index + 1]?.index ?? source.length;
    // Wiring between handlers can legitimately reference mutation helpers.
    // Keep that evidence out of the preceding handler's read/write contract.
    const block = source.slice(sourceIndex, nextRoute);
    const registrar = block.match(/\n  register[A-Z][A-Za-z0-9]*Routes?\s*\(/);
    return {
      method: match[1]!.toUpperCase() as DeclaredRoute["method"],
      path: match[2]!, sourceName, sourceIndex,
      handlerSource: block.slice(0, registrar?.index)
    };
  });
}

export const declaredRoutes = routeSources.flatMap(({ name, source }) => extractRoutes(name, source));

// Match the product-owner boundary in AGENTS.md. Suffix and name exceptions
// stay in the inventory for explicit classification by the mutation contract.
export const nonAiRoutes = declaredRoutes.filter(({ path }) =>
  !path.includes("/ai/") && !path.startsWith("/api/v1/ai/") && !path.startsWith("/api/v1/agent/")
);
