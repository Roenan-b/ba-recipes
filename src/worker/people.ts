/**
 * People in the recipe book and their one-time sign-in links.
 *
 * Only the owner (signed in with the PASSPHRASE secret) can add people or
 * make links for them. Anyone can make a link for themselves, to sign in on
 * another phone or computer. Links are 256-bit secrets kept only as SHA-256
 * hashes, work once, and expire after LINK_TTL_MS.
 */
import type { Person, SessionUser, SignInLink } from "../shared/types";
import { LIMITS, ValidationError, requiredName } from "../shared/validation";
import { LINKS_KEPT_PER_PERSON, LINK_TTL_MS, issueLinkToken } from "./auth";
import { HttpError, badRequest } from "./http";

export function requireOwner(user: SessionUser): void {
  if (!user.is_owner) throw new HttpError(403, "forbidden");
}

function personName(body: Record<string, unknown>): string {
  try {
    return requiredName(body, "name", LIMITS.personName).trim();
  } catch (err) {
    if (err instanceof ValidationError) throw badRequest(err);
    throw err;
  }
}

export async function listPeople(db: D1Database, user: SessionUser, now: number): Promise<{ people: Person[] }> {
  requireOwner(user);
  const { results } = await db
    .prepare(
      `SELECT u.id AS id, u.name AS name, u.is_owner AS is_owner, u.created_at AS created_at,
              (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS devices
       FROM users u ORDER BY u.is_owner DESC, u.created_at`,
    )
    .bind(now)
    .all<Omit<Person, "is_owner"> & { is_owner: number }>();
  return { people: results.map((p) => ({ ...p, is_owner: p.is_owner === 1 })) };
}

export async function addPerson(
  db: D1Database,
  user: SessionUser,
  now: number,
  body: Record<string, unknown>,
): Promise<{ person: Person }> {
  requireOwner(user);
  const name = personName(body);
  // The count check and the insert run as one statement, so two quick taps
  // cannot go past the limit.
  const row = await db
    .prepare(
      `INSERT INTO users (name, is_owner, created_at)
       SELECT ?, 0, ? WHERE (SELECT COUNT(*) FROM users) < ?
       RETURNING id, name, is_owner, created_at`,
    )
    .bind(name, now, LIMITS.people)
    .first<{ id: number; name: string; is_owner: number; created_at: number }>();
  if (!row) throw new HttpError(409, "conflict", {}, { reason: "too_many_people" });
  return { person: { ...row, is_owner: false, devices: 0 } };
}

export async function renamePerson(
  db: D1Database,
  user: SessionUser,
  personId: number,
  body: Record<string, unknown>,
): Promise<{ person: { id: number; name: string } }> {
  requireOwner(user);
  const name = personName(body);
  const result = await db.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, personId).run();
  if (result.meta.changes === 0) throw new HttpError(404, "not_found");
  return { person: { id: personId, name } };
}

/** Signs a person out on every device and cancels their unused links (for a lost phone). */
export async function signOutEverywhere(db: D1Database, user: SessionUser, personId: number): Promise<void> {
  requireOwner(user);
  const exists = await db.prepare("SELECT id FROM users WHERE id = ?").bind(personId).first();
  if (!exists) throw new HttpError(404, "not_found");
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(personId),
    db.prepare("DELETE FROM sign_in_links WHERE user_id = ?").bind(personId),
  ]);
}

/**
 * Makes a one-time sign-in link. The owner may make one for anyone; everyone
 * else only for themselves (person_id omitted or their own id).
 */
export async function createLink(
  db: D1Database,
  user: SessionUser,
  now: number,
  body: Record<string, unknown>,
): Promise<SignInLink> {
  const requested = body.person_id;
  let personId = user.id;
  if (requested !== undefined) {
    if (typeof requested !== "number" || !Number.isSafeInteger(requested) || requested < 1) {
      throw badRequest(new ValidationError("person_id", "must be a person's id"));
    }
    personId = requested;
  }
  if (personId !== user.id) requireOwner(user);
  const exists = await db.prepare("SELECT id FROM users WHERE id = ?").bind(personId).first();
  if (!exists) throw new HttpError(404, "not_found");

  const { token, tokenHash } = await issueLinkToken();
  const expiresAt = now + LINK_TTL_MS;
  await db.batch([
    db.prepare("DELETE FROM sign_in_links WHERE expires_at <= ?").bind(now),
    db
      .prepare("INSERT INTO sign_in_links (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(tokenHash, personId, now, expiresAt),
    db
      .prepare(
        `DELETE FROM sign_in_links WHERE user_id = ? AND token_hash NOT IN (
           SELECT token_hash FROM sign_in_links WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
      )
      .bind(personId, personId, LINKS_KEPT_PER_PERSON),
  ]);
  return { person_id: personId, token, expires_at: expiresAt };
}

/** Uses up a link and returns its person, or null if it is unknown, used or expired. */
export async function consumeLink(db: D1Database, tokenHash: string, now: number): Promise<SessionUser | null> {
  // DELETE ... RETURNING makes the link single-use even if it is opened twice at once.
  const used = await db
    .prepare("DELETE FROM sign_in_links WHERE token_hash = ? RETURNING user_id, expires_at")
    .bind(tokenHash)
    .first<{ user_id: number; expires_at: number }>();
  if (!used || used.expires_at <= now) return null;
  const person = await db
    .prepare("SELECT id, name, is_owner FROM users WHERE id = ?")
    .bind(used.user_id)
    .first<{ id: number; name: string; is_owner: number }>();
  return person ? { id: person.id, name: person.name, is_owner: person.is_owner === 1 } : null;
}
