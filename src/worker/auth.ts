/**
 * Owner passphrase sign-in, per-person sessions and one-time sign-in links.
 *
 * - SEC-1: the submitted passphrase and the secret are each HMAC'd under a
 *   fresh random key and the two MACs are compared in constant time, so the
 *   comparison leaks neither length nor content through timing.
 * - SEC-3: the session token is 256 random bits. Only its SHA-256 hash is
 *   stored. The cookie also carries a MAC of the token under a key derived
 *   from the passphrase, so a forged or random cookie is rejected without
 *   any D1 query (SEC-6, T-10). Rotating the passphrase signs out every
 *   device, which is the intended effect of a rotation.
 * - SEC-4: 5 failed sign-ins within 15 minutes from one client IP hash lock
 *   that client out for 15 minutes from the 5th failure. Failed sign-in links
 *   count toward the same limit.
 * - Every session belongs to one person (users.id). Route handlers receive
 *   that person and scope every query to them.
 */
import { HttpError } from "./http";
import type { Env } from "./env";
import {
  base64url,
  constantTimeEqual,
  fromBase64url,
  hex,
  hmac,
  randomBytes,
  sha256,
  utf8,
} from "./crypto";

export const SESSION_COOKIE = "__Host-session";
export const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
/** A session's expiry slides forward at most once a day, which keeps writes low. */
export const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
/** Refuse to run with a short secret; the SRS asks for at least four random words. */
export const MIN_PASSPHRASE_LENGTH = 16;

const TOKEN_BYTES = 32;
const MAC_BYTES = 16;

export function requirePassphrase(env: Env): string {
  const secret = env.PASSPHRASE;
  if (typeof secret !== "string" || secret.length < MIN_PASSPHRASE_LENGTH) {
    throw new HttpError(503, "not_configured");
  }
  return secret;
}

async function derivedKey(secret: string, purpose: string): Promise<Uint8Array> {
  return hmac(utf8(secret), `ba-recipes:${purpose}:v1`);
}

export async function passphraseMatches(submitted: string, secret: string): Promise<boolean> {
  const key = randomBytes(32);
  const [a, b] = await Promise.all([hmac(key, submitted), hmac(key, secret)]);
  return constantTimeEqual(a, b);
}

export async function hashIp(secret: string, ip: string): Promise<string> {
  return hex(await hmac(await derivedKey(secret, "ip"), ip));
}

export interface IssuedToken {
  cookieValue: string;
  tokenHash: string;
}

export async function issueToken(secret: string): Promise<IssuedToken> {
  const token = randomBytes(TOKEN_BYTES);
  const mac = (await hmac(await derivedKey(secret, "session"), token)).slice(0, MAC_BYTES);
  return {
    cookieValue: `${base64url(token)}.${base64url(mac)}`,
    tokenHash: hex(await sha256(token)),
  };
}

/** Checks the cookie's MAC without touching D1. Returns the token hash or null. */
export async function verifyCookieValue(secret: string, value: string): Promise<string | null> {
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const token = fromBase64url(parts[0] as string);
  const mac = fromBase64url(parts[1] as string);
  if (!token || !mac || token.length !== TOKEN_BYTES || mac.length !== MAC_BYTES) return null;
  const expected = (await hmac(await derivedKey(secret, "session"), token)).slice(0, MAC_BYTES);
  if (!constantTimeEqual(mac, expected)) return null;
  return hex(await sha256(token));
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function sessionCookie(value: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedSessionCookie(): string {
  return sessionCookie("", 0);
}

export interface SessionUser {
  id: number;
  name: string;
  is_owner: boolean;
}

export interface SessionState {
  tokenHash: string;
  user: SessionUser;
  /** Set when the session's expiry was extended and the cookie should be re-sent. */
  refreshedCookie?: string;
}

/**
 * Resolves the session for an authenticated route. The cookie's presence and
 * MAC are checked first, so requests without a valid-looking cookie are
 * rejected before any database access.
 */
export async function requireSession(request: Request, env: Env, now: number): Promise<SessionState> {
  const secret = requirePassphrase(env);
  const value = readCookie(request, SESSION_COOKIE);
  if (!value) throw new HttpError(401, "not_signed_in");
  const tokenHash = await verifyCookieValue(secret, value);
  if (!tokenHash) throw new HttpError(401, "not_signed_in");

  const row = await env.DB.prepare(
    `SELECT s.expires_at AS expires_at, s.last_seen_at AS last_seen_at, u.id AS id, u.name AS name, u.is_owner AS is_owner
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{ expires_at: number; last_seen_at: number; id: number; name: string; is_owner: number }>();
  if (!row || row.expires_at <= now) throw new HttpError(401, "not_signed_in");
  const user: SessionUser = { id: row.id, name: row.name, is_owner: row.is_owner === 1 };

  if (now - row.last_seen_at >= SESSION_REFRESH_MS) {
    await env.DB.prepare("UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?")
      .bind(now + SESSION_TTL_MS, now, tokenHash)
      .run();
    return { tokenHash, user, refreshedCookie: sessionCookie(value, SESSION_TTL_MS / 1000) };
  }
  return { tokenHash, user };
}

export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

/** Returns the time the lockout ends, or null if the client may try again. */
export async function lockedUntil(env: Env, ipHash: string, now: number): Promise<number | null> {
  const { results } = await env.DB.prepare(
    "SELECT attempted_at FROM login_attempts WHERE ip_hash = ? AND attempted_at > ? ORDER BY attempted_at DESC LIMIT ?",
  )
    .bind(ipHash, now - LOGIN_WINDOW_MS - LOCKOUT_MS, LOGIN_MAX_FAILURES)
    .all<{ attempted_at: number }>();
  if (results.length < LOGIN_MAX_FAILURES) return null;
  const newest = (results[0] as { attempted_at: number }).attempted_at;
  const oldest = (results[results.length - 1] as { attempted_at: number }).attempted_at;
  if (newest - oldest > LOGIN_WINDOW_MS) return null;
  const until = newest + LOCKOUT_MS;
  return until > now ? until : null;
}

/** Starts a session for a person and returns the Set-Cookie header value. */
export async function startSession(env: Env, secret: string, userId: number, now: number): Promise<{
  cookie: string;
  statement: D1PreparedStatement;
}> {
  const { cookieValue, tokenHash } = await issueToken(secret);
  return {
    cookie: sessionCookie(cookieValue, SESSION_TTL_MS / 1000),
    statement: env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(tokenHash, userId, now, now + SESSION_TTL_MS, now),
  };
}

/* ---------- one-time sign-in links ---------- */

/** A link works once, for this long after it is made. */
export const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Only the newest few unused links per person stay valid. */
export const LINKS_KEPT_PER_PERSON = 3;
const LINK_BYTES = 32;

export interface IssuedLink {
  /** 256-bit secret, base64url. Goes in the link's #fragment, never in a URL path or query. */
  token: string;
  tokenHash: string;
}

export async function issueLinkToken(): Promise<IssuedLink> {
  const token = randomBytes(LINK_BYTES);
  return { token: base64url(token), tokenHash: hex(await sha256(token)) };
}

/** Returns the hash to look up, or null when the token cannot be one we issued. */
export async function linkTokenHash(value: unknown): Promise<string | null> {
  if (typeof value !== "string" || value.length > 64) return null;
  const token = fromBase64url(value);
  if (!token || token.length !== LINK_BYTES) return null;
  return hex(await sha256(token));
}

/** Records a failed sign-in (wrong passphrase or bad link) for the rate limit. */
export function failedAttempt(env: Env, ipHash: string, now: number): Promise<D1Result> {
  return env.DB.prepare("INSERT INTO login_attempts (ip_hash, attempted_at) VALUES (?, ?)").bind(ipHash, now).run();
}

export async function throwIfLockedOut(env: Env, ipHash: string, now: number): Promise<void> {
  const until = await lockedUntil(env, ipHash, now);
  if (until !== null) {
    const retryAfter = Math.ceil((until - now) / 1000);
    throw new HttpError(429, "locked_out", { "Retry-After": String(retryAfter) }, { retry_after: retryAfter });
  }
}
