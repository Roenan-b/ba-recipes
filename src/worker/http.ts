import type { ApiErrorCode } from "../shared/types";
import { LIMITS, ValidationError, isPlainObject } from "../shared/validation";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    public readonly extraHeaders: Record<string, string> = {},
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
    this.name = "HttpError";
  }
}

/**
 * Headers on every API response (SEC-9, SEC-11). Static files get the same
 * policy from public/_headers, because they are served without running the
 * Worker.
 */
export const API_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers });
}

export function errorResponse(err: HttpError): Response {
  return json({ error: err.code, ...(err.details ?? {}) }, err.status, err.extraHeaders);
}

/**
 * Reads a JSON object body. Requires `Content-Type: application/json`, which
 * a plain HTML form on another site cannot send, and caps the size (SEC-10).
 */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type");
  }
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > LIMITS.bodyBytes) throw new HttpError(413, "payload_too_large");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > LIMITS.bodyBytes) {
    throw new HttpError(413, "payload_too_large");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "bad_request");
  }
  if (!isPlainObject(parsed)) throw new HttpError(400, "bad_request");
  return parsed;
}

/** Converts validation failures into 400 responses that name the field. */
export function badRequest(err: ValidationError): HttpError {
  return new HttpError(400, "bad_request", {}, { field: err.field });
}
