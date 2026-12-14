import { env, exports } from "cloudflare:workers";
import type { Env } from "../../src/worker/env";

export const ORIGIN = "https://recipes.test";
export const PASSPHRASE = "test lantern pepper river orchard";

let ipCounter = 0;
/** A fresh client IP per call keeps sign-in rate limits from leaking between tests. */
export function freshIp(): string {
  ipCounter += 1;
  return `198.51.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  cookie?: string;
  origin?: string | null;
  ip?: string;
  clientId?: string;
  contentType?: string;
}

export function buildRequest(path: string, opts: CallOptions = {}): Request {
  const method = opts.method ?? "GET";
  const headers = new Headers();
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  const origin = opts.origin === undefined ? (method === "GET" ? null : ORIGIN) : opts.origin;
  if (origin) headers.set("Origin", origin);
  headers.set("CF-Connecting-IP", opts.ip ?? "192.0.2.10");
  if (opts.clientId) headers.set("X-Client-Id", opts.clientId);
  let body: string | undefined;
  if (opts.rawBody !== undefined) body = opts.rawBody;
  else if (opts.body !== undefined) body = JSON.stringify(opts.body);
  if (body !== undefined) headers.set("Content-Type", opts.contentType ?? "application/json");
  return new Request(`${ORIGIN}${path}`, { method, headers, body });
}

export async function call(path: string, opts: CallOptions = {}): Promise<Response> {
  return exports.default.fetch(buildRequest(path, opts));
}

export async function callJson<T = Record<string, unknown>>(
  path: string,
  opts: CallOptions = {},
): Promise<{ status: number; body: T; res: Response }> {
  const res = await call(path, opts);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as T, res };
}

export function cookieFrom(res: Response): string {
  const header = res.headers.get("Set-Cookie");
  if (!header) throw new Error("no Set-Cookie header");
  return header.split(";")[0] as string;
}

export async function signIn(ip = freshIp()): Promise<string> {
  const res = await call("/api/session", { method: "POST", body: { passphrase: PASSPHRASE }, ip });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status}`);
  return cookieFrom(res);
}

export async function createRecipe(cookie: string, name: string, extra: Record<string, unknown> = {}) {
  const { status, body } = await callJson<{ recipe: { id: string; updated_at: number } }>("/api/recipes", {
    method: "POST",
    cookie,
    body: { name, ...extra },
  });
  if (status !== 201) throw new Error(`create failed: ${status}`);
  return body.recipe;
}

export async function addIngredient(cookie: string, recipeId: string, fields: Record<string, unknown>) {
  const { status, body } = await callJson<{ ingredient: { id: string; position: number } }>(
    `/api/recipes/${recipeId}/ingredients`,
    { method: "POST", cookie, body: fields },
  );
  if (status !== 201) throw new Error(`add ingredient failed: ${status}`);
  return body.ingredient;
}

export async function addStep(cookie: string, recipeId: string, fields: Record<string, unknown>) {
  const { status, body } = await callJson<{ step: { id: string; position: number } }>(
    `/api/recipes/${recipeId}/steps`,
    { method: "POST", cookie, body: fields },
  );
  if (status !== 201) throw new Error(`add step failed: ${status}`);
  return body.step;
}

/**
 * Wraps env.DB so a test can assert that a request never reached D1.
 * Counts every prepare(), batch(), exec() and dump() call.
 */
export function countingEnv(overrides: Partial<Env> = {}): { env: Env; count: () => number } {
  let calls = 0;
  const db = new Proxy(env.DB, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          calls += 1;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return value;
    },
  });
  return { env: { ...(env as unknown as Env), DB: db, ...overrides }, count: () => calls };
}

/** As the owner, adds a person and returns their id and a one-time link token. */
export async function addPerson(ownerCookie: string, name: string): Promise<{ id: number; token: string }> {
  const added = await callJson<{ person: { id: number } }>("/api/people", {
    method: "POST",
    cookie: ownerCookie,
    body: { name },
  });
  if (added.status !== 201) throw new Error(`add person failed: ${added.status}`);
  const link = await callJson<{ token: string }>("/api/sign-in-links", {
    method: "POST",
    cookie: ownerCookie,
    body: { person_id: added.body.person.id },
  });
  if (link.status !== 201) throw new Error(`make link failed: ${link.status}`);
  return { id: added.body.person.id, token: link.body.token };
}

export async function redeemLink(token: string, ip = freshIp()): Promise<Response> {
  return call("/api/session/link", { method: "POST", body: { token }, ip });
}

/** Adds a person as the owner and signs in as them; returns their id and cookie. */
export async function signInAsNewPerson(ownerCookie: string, name: string): Promise<{ id: number; cookie: string }> {
  const { id, token } = await addPerson(ownerCookie, name);
  const res = await redeemLink(token);
  if (res.status !== 200) throw new Error(`link sign-in failed: ${res.status}`);
  return { id, cookie: cookieFrom(res) };
}
