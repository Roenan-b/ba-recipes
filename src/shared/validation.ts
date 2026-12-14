/**
 * Server-side input validation (SEC-10). The front end uses the same limits
 * for maxLength so she never types past a limit without seeing it.
 */
export const LIMITS = {
  recipeName: 120,
  /** SRS gives no limit for the short dish note; 500 is an assumption. */
  recipeNote: 500,
  ingredientField: 200,
  stepText: 2000,
  rowsPerList: 100,
  searchQuery: 120,
  personName: 60,
  /** People in one recipe book, owner included. Keeps a free-tier database small. */
  people: 25,
  bodyBytes: 64 * 1024,
} as const;

export class ValidationError extends Error {
  constructor(public readonly field: string, message: string) {
    super(`${field}: ${message}`);
    this.name = "ValidationError";
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Length in Unicode code points, so Vietnamese letters count once each when precomposed. */
export function charLength(value: string): number {
  let n = 0;
  for (const _ of value) n++;
  return n;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function optionalText(
  body: Record<string, unknown>,
  field: string,
  max: number,
): string | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ValidationError(field, "must be text");
  if (value.includes("\u0000")) throw new ValidationError(field, "contains a null character");
  if (charLength(value) > max) throw new ValidationError(field, `must be at most ${max} characters`);
  return value;
}

export function requiredName(body: Record<string, unknown>, field: string, max: number): string {
  const value = optionalText(body, field, max);
  if (value === undefined || value.trim().length === 0) {
    throw new ValidationError(field, "is required");
  }
  return value;
}

export function optionalPosition(body: Record<string, unknown>): number | undefined {
  const value = body.position;
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e12) {
    throw new ValidationError("position", "must be a finite number");
  }
  return value;
}

export function optionalId(body: Record<string, unknown>): string | undefined {
  const value = body.id;
  if (value === undefined) return undefined;
  if (!isUuid(value)) throw new ValidationError("id", "must be a UUID");
  return value.toLowerCase();
}

export function optionalStatus(body: Record<string, unknown>): "draft" | "finished" | undefined {
  const value = body.status;
  if (value === undefined) return undefined;
  if (value !== "draft" && value !== "finished") {
    throw new ValidationError("status", "must be draft or finished");
  }
  return value;
}

export function optionalLastStep(body: Record<string, unknown>): number | undefined {
  const value = body.last_step;
  if (value === undefined) return undefined;
  if (value !== 1 && value !== 2 && value !== 3) {
    throw new ValidationError("last_step", "must be 1, 2 or 3");
  }
  return value;
}

/** Client ids are random UUIDs generated per browser; anything else is ignored. */
export function sanitizeClientId(value: string | null): string {
  return value !== null && isUuid(value) ? value.toLowerCase() : "";
}
