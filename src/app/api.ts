import type { ApiErrorCode } from "../shared/types";
import { clientId } from "./clientId";
import { idbGet, idbSet } from "./idb";

/** Why a request did not succeed, in the terms the UI cares about. */
export type FailureKind = "offline" | "signed_out" | "quota" | "retry" | "rejected";

export class ApiError extends Error {
  constructor(
    public readonly kind: FailureKind,
    public readonly status: number,
    public readonly code: ApiErrorCode | "network",
    public readonly body: Record<string, unknown> = {},
  ) {
    super(`${kind}:${code}`);
    this.name = "ApiError";
  }
}

type Listener = () => void;
const signedOutListeners = new Set<Listener>();

/** Called whenever the server says this device is not signed in. */
export function onSignedOut(listener: Listener): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

function classify(status: number, code: ApiErrorCode): FailureKind {
  if (status === 401) return "signed_out";
  if (code === "quota") return "quota";
  if (status >= 500 || status === 408 || status === 429) return "retry";
  return "rejected";
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: {
        "X-Client-Id": clientId(),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("offline", 0, "network");
  }
  if (res.status === 204) return undefined as T;
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON body, for example a captive portal page.
    if (!res.ok) throw new ApiError("retry", res.status, "unavailable");
  }
  if (!res.ok) {
    const code = (typeof parsed.error === "string" ? parsed.error : "unavailable") as ApiErrorCode;
    const kind = classify(res.status, code);
    if (kind === "signed_out" && path !== "/api/session") signedOutListeners.forEach((l) => l());
    throw new ApiError(kind, res.status, code, parsed);
  }
  return parsed as T;
}

/**
 * GET with a last-known copy kept in IndexedDB, so recipes she has opened
 * before still show when the phone is offline. Returns `stale: true` when
 * the copy came from the cache.
 */
export async function getCached<T>(path: string): Promise<{ data: T; stale: boolean }> {
  try {
    const data = await request<T>("GET", path);
    void idbSet(`cache:${path}`, data);
    return { data, stale: false };
  } catch (err) {
    if (err instanceof ApiError && (err.kind === "offline" || err.kind === "retry" || err.kind === "quota")) {
      const cached = await idbGet<T>(`cache:${path}`);
      if (cached !== undefined) return { data: cached, stale: true };
    }
    throw err;
  }
}

export function forgetCached(path: string): void {
  void idbSet(`cache:${path}`, undefined);
}
