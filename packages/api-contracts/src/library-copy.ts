export const libraryCopyKinds = ["scene", "journal", "handout", "encounter", "table", "deck", "image"] as const;
export type LibraryCopyKind = typeof libraryCopyKinds[number];
export const libraryCopyLimits = { records: 40, credit: 300, imageBytes: 48 * 1024 * 1024 } as const;
const reasons = ["background", "attachment", "pin", "journal link", "folder", "encounter map"] as const;

export type LibraryReference = { kind: LibraryCopyKind; id: string };
export type LibraryDependency = LibraryReference & { relation: typeof reasons[number] };
export type LibraryItem = LibraryReference & {
  name: string;
  updatedAt: string;
  summary: string;
  dependencies: LibraryDependency[];
  omissions: string[];
  image?: { mimeType: string; sizeBytes: number };
};
export type LibraryCampaign = { id: string; name: string; updatedAt: string };
export type LibraryCatalog = {
  destination: LibraryCampaign;
  sources: LibraryCampaign[];
  items: LibraryItem[];
  unavailable: number;
  unavailableEncounters?: number;
};
export type LibrarySelection = LibraryReference & { expectedUpdatedAt: string; name?: string };
export type LibraryCopyDraft = {
  sourceCampaignId: string;
  expectedSourceUpdatedAt: string;
  expectedUpdatedAt: string;
  selection: LibrarySelection[];
  credit: string;
};
export type LibraryCopyRequest = LibraryCopyDraft & {
  fingerprint: string;
  confirmRights: true;
};
export type LibraryPreviewItem = LibraryReference & {
  name: string;
  details: string;
  linked: number;
  omitted: number;
  encounter?: {
    roster: Array<{ name: string; count: number }>;
    partySize: number;
    difficulty?: string;
  };
};
export type LibraryCopyPreview = {
  fingerprint: string;
  items: LibraryPreviewItem[];
  credits: { title: string; body: string };
  imageBytes: number;
};
export type LibraryCopyReceipt = {
  campaignUpdatedAt: string;
  created: Array<LibraryReference & { name: string }>;
  creditsJournalId: string;
  storedBytes: number;
};

const id = { type: "string", minLength: 1, maxLength: 256 };
const text = { type: "string" };
const name = { ...text, pattern: "\\S", maxLength: 160 };
const revision = { type: "string", format: "date-time" };
const count = { type: "integer", minimum: 0 };
const kind = { type: "string", enum: libraryCopyKinds };
const reference = { id, kind };
const fingerprint = { type: "string", pattern: "^[a-f0-9]{64}$" };
const shape = (properties: Record<string, unknown>, optional: string[] = []) => ({
  type: "object", additionalProperties: false, properties, required: Object.keys(properties).filter((key) => !optional.includes(key)),
});
const list = (items: unknown) => ({ type: "array", items });
const campaign = shape({ id, name: text, updatedAt: revision });
const draft = {
  sourceCampaignId: id, expectedSourceUpdatedAt: revision, expectedUpdatedAt: revision,
  selection: { ...list(shape({ ...reference, name, expectedUpdatedAt: revision }, ["name"])), minItems: 1, maxItems: libraryCopyLimits.records },
  credit: { ...name, maxLength: libraryCopyLimits.credit },
};
export const libraryCopySchemas = {
  LibraryCatalog: shape({
    destination: campaign, sources: list(campaign), unavailable: count, unavailableEncounters: count,
    items: list(shape({
      ...reference, name: text, updatedAt: revision, summary: text, omissions: list(text),
      dependencies: list(shape({ ...reference, relation: { type: "string", enum: reasons } })),
      image: shape({ mimeType: text, sizeBytes: count }),
    }, ["image"])),
  }, ["unavailableEncounters"]),
  LibraryCopyDraft: shape(draft),
  LibraryCopyRequest: shape({ ...draft, fingerprint, confirmRights: { type: "boolean", enum: [true] } }),
  LibraryCopyPreview: shape({
    fingerprint, credits: shape({ title: text, body: text }), imageBytes: count,
    items: list(shape({
      ...reference, name: text, details: text, linked: count, omitted: count,
      encounter: shape({ roster: list(shape({ name: text, count })), partySize: count, difficulty: text }, ["difficulty"]),
    }, ["encounter"])),
  }),
  LibraryCopyReceipt: shape({
    campaignUpdatedAt: revision, created: list(shape({ ...reference, name: text })), creditsJournalId: id, storedBytes: count,
  }),
};
