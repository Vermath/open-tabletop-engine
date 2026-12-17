const id = { type: "string", minLength: 1 };
const linkId = { type: "string", pattern: "^[A-Za-z0-9:_-]{1,160}$" };
const label = { type: "string", minLength: 1, maxLength: 60, pattern: "\\S" };
const kind = { type: "string", enum: ["stairs", "portal"] };
const audience = { type: "string", enum: ["players", "gm"] };
const timestamp = { type: "string", format: "date-time" };
const position = { type: "number", minimum: 0, maximum: 100000 };
const size = { ...position, minimum: 1 };
const area = { label, x: position, y: position, width: size, height: size };
const bool = { type: "boolean" };
const party = { type: "array", minItems: 1, maxItems: 32 };

function object(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: "object", properties, required, additionalProperties: false };
}

export const sceneLevelSchemas = {
  SceneLevels: object({
    links: { type: "array", maxItems: 32, items: object({ id: linkId, kind, audience, destinationSceneId: id, ...area }) },
    arrivals: { type: "array", items: id, uniqueItems: true },
    undo: object({
      id, fromSceneId: id, toSceneId: id, at: timestamp, activated: bool,
      tokens: { ...party, items: object({ id, x: position, y: position, admitted: bool }) },
      priorCoverOverrides: { type: "array", items: { $ref: "#/components/schemas/SceneCoverOverride" } },
      priorTemplateTargets: { type: "array", items: object({ annotationId: id, tokenIds: { type: "array", items: id } }) },
    }, ["id", "fromSceneId", "toSceneId", "at", "activated", "tokens"]),
  }, ["links"]),
  SceneLevelOffer: object({ linkId, tokenId: id, kind, label }),
  SceneLevelCommand: {
    oneOf: [
      object({
        action: { type: "string", enum: ["connect"] }, expectedUpdatedAt: timestamp, linkId, kind, audience,
        destinationSceneId: id, expectedDestinationUpdatedAt: timestamp, entry: object(area), exit: object(area),
      }),
      object({ action: { type: "string", enum: ["remove"] }, expectedUpdatedAt: timestamp, linkId, expectedDestinationUpdatedAt: timestamp }),
      object({
        action: { type: "string", enum: ["travel"] }, expectedUpdatedAt: timestamp, linkId,
        tokens: { ...party, items: object({ id, expectedUpdatedAt: timestamp }) },
        activate: bool, expectedDestinationUpdatedAt: timestamp,
      }, ["action", "expectedUpdatedAt", "linkId", "tokens"]),
      object({ action: { type: "string", enum: ["undo"] }, expectedUpdatedAt: timestamp, transferId: id }),
    ],
  },
  SceneLevelResult: object({
    action: { type: "string", enum: ["connect", "remove", "travel", "undo"] },
    movedCount: { type: "integer", minimum: 0, maximum: 32 },
  }),
};
