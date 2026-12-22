import { httpError } from "./httpError.js";

// Express query values can be string | string[] | ParsedQs...
// Only a plain non-empty string is a usable filter value.
export const queryString = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

// Digits only: rejects "-5", "0", "2.5", "abc", "1e2" and "0x10".
const positiveInt = (value: unknown, fallback: number, name: string): number => {
  if (value === undefined) return fallback;

  const raw = queryString(value);
  if (raw === undefined || !/^\d+$/.test(raw)) {
    throw httpError(400, `${name} must be a positive integer`);
  }

  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw httpError(400, `${name} must be a positive integer`);
  }

  return number;
};

// Consistent ?page= / ?limit= parsing for every list endpoint.
// Invalid values are rejected instead of silently coerced; a limit above
// the maximum is capped (the documented "max 50" behavior).
export const parsePagination = (
  query: { page?: unknown; limit?: unknown },
  defaults: { limit?: number; maxLimit?: number } = {}
): { page: number; limit: number } => {
  const { limit: defaultLimit = 10, maxLimit = 50 } = defaults;

  const page = positiveInt(query.page, 1, "page");
  const limit = positiveInt(query.limit, defaultLimit, "limit");

  return { page, limit: Math.min(limit, maxLimit) };
};

// The metadata every paginated list response carries.
export const paginationMeta = (total: number, page: number, limit: number) => ({
  total,
  page,
  totalPages: Math.ceil(total / limit),
});

// Validate an optional enum query value (status, role, ...).
// An absent or empty value means "no filter"; anything else must be allowed.
export const parseEnum = <T extends string>(
  value: unknown,
  allowed: readonly T[],
  name: string
): T | undefined => {
  const raw = queryString(value);
  if (raw === undefined) return undefined;

  if (!(allowed as readonly string[]).includes(raw)) {
    throw httpError(400, `${name} must be one of: ${allowed.join(", ")}`);
  }

  return raw as T;
};
