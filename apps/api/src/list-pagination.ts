import { apiContractPolicy } from "@open-tabletop/api-contracts";

export interface ListPaginationQuery {
  limit?: string;
  cursor?: string;
  offset?: string;
}

type ListPagination = { requested: false } | { requested: true; limit: number; offset: number };

type PaginatedList<T> = { items: T[]; pagination: { limit: number; offset: number; totalCount: number; nextCursor?: string } };

const LIST_DEFAULT_LIMIT = apiContractPolicy.pagination.defaultLimit;
const LIST_MAX_LIMIT = apiContractPolicy.pagination.maxLimit;

export function normalizeListPagination(query: ListPaginationQuery): ListPagination | { error: string } {
  const hasLimit = hasQueryValue(query.limit);
  const hasCursor = hasQueryValue(query.cursor);
  const hasOffset = hasQueryValue(query.offset);
  if (!hasLimit && !hasCursor && !hasOffset) return { requested: false };
  if (hasCursor && hasOffset) return { error: "Use either cursor or offset, not both" };

  const limit = hasLimit ? parseIntegerQueryValue(query.limit, "Pagination limit") : { value: LIST_DEFAULT_LIMIT };
  if ("error" in limit) return limit;
  if (limit.value < 1 || limit.value > LIST_MAX_LIMIT) return { error: `Pagination limit must be an integer from 1 to ${LIST_MAX_LIMIT}` };

  if (hasCursor) {
    const offset = decodeListCursor(query.cursor);
    if (offset === undefined) return { error: "Pagination cursor is invalid" };
    return { requested: true, limit: limit.value, offset };
  }

  const offset = hasOffset ? parseIntegerQueryValue(query.offset, "Pagination offset") : { value: 0 };
  if ("error" in offset) return offset;
  if (offset.value < 0) return { error: "Pagination offset must be a nonnegative integer" };
  return { requested: true, limit: limit.value, offset: offset.value };
}

export function paginateList<T>(items: T[], pagination: Extract<ListPagination, { requested: true }>): PaginatedList<T> {
  const pageItems = items.slice(pagination.offset, pagination.offset + pagination.limit);
  const nextOffset = pagination.offset + pageItems.length;
  return { items: pageItems, pagination: { limit: pagination.limit, offset: pagination.offset, totalCount: items.length, ...(nextOffset < items.length ? { nextCursor: encodeListCursor(nextOffset) } : {}) } };
}

function hasQueryValue(value: string | undefined): boolean {
  return value !== undefined && value !== "";
}

function parseIntegerQueryValue(value: string | undefined, label: string): { value: number } | { error: string } {
  if (value === undefined || value === "") return { error: `${label} is required` };
  if (!/^\d+$/.test(value)) return { error: `${label} must be an integer` };
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return { error: `${label} must be a safe integer` };
  return { value: parsed };
}

function encodeListCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), "utf8").toString("base64url");
}

function decodeListCursor(value: string | undefined): number | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { offset?: unknown };
    const offset = parsed.offset;
    return typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0 ? offset : undefined;
  } catch {
    return undefined;
  }
}
