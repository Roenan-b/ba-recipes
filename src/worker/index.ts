/**
 * Ba's Recipes Worker: JSON API under /api/* plus the daily purge.
 * Static files are served by Workers Static Assets without running this code
 * (wrangler.jsonc: run_worker_first only for /api/*).
 */
import { sanitizeClientId } from "../shared/validation";
import {
  type SessionUser,
  clearedSessionCookie,
  clientIp,
  failedAttempt,
  hashIp,
  linkTokenHash,
  lockedUntil,
  passphraseMatches,
  readCookie,
  requirePassphrase,
  requireSession,
  SESSION_COOKIE,
  startSession,
  throwIfLockedOut,
  verifyCookieValue,
} from "./auth";
import type { Env } from "./env";
import { API_SECURITY_HEADERS, HttpError, errorResponse, json, noContent, readJsonObject } from "./http";
import { addPerson, consumeLink, createLink, listPeople, renamePerson, signOutEverywhere } from "./people";
import {
  type Ctx,
  createRecipe,
  createRow,
  deleteRecipe,
  deleteRow,
  exportAll,
  getRecipe,
  getRecipeMeta,
  listDeleted,
  listRecipes,
  patchRecipe,
  patchRow,
  purge,
  restoreRecipe,
} from "./recipes";

interface RouteInput {
  request: Request;
  env: Env;
  url: URL;
  params: string[];
  ctx: Ctx;
  /** The signed-in person. Only set on routes with auth: true. */
  user: SessionUser;
}

interface Route {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  pattern: RegExp;
  /** Route template used in logs, so ids and text never reach the logs (SEC-13). */
  name: string;
  auth: boolean;
  handler: (input: RouteInput) => Promise<Response>;
}

const ID = "([0-9a-fA-F-]{36})";
const PERSON_ID = "([1-9][0-9]{0,8})";

const routes: Route[] = [
  { method: "POST", pattern: /^\/api\/session$/, name: "/api/session", auth: false, handler: signIn },
  { method: "DELETE", pattern: /^\/api\/session$/, name: "/api/session", auth: false, handler: signOut },
  {
    method: "GET",
    pattern: /^\/api\/session$/,
    name: "/api/session",
    auth: true,
    handler: async ({ user }) => json({ signed_in: true, user }),
  },
  { method: "POST", pattern: /^\/api\/session\/link$/, name: "/api/session/link", auth: false, handler: signInWithLink },
  {
    method: "POST",
    pattern: /^\/api\/sign-in-links$/,
    name: "/api/sign-in-links",
    auth: true,
    handler: async ({ request, env, ctx, user }) =>
      json(await createLink(env.DB, user, ctx.now, await readJsonObject(request)), 201),
  },
  {
    method: "GET",
    pattern: /^\/api\/people$/,
    name: "/api/people",
    auth: true,
    handler: async ({ env, ctx, user }) => json(await listPeople(env.DB, user, ctx.now)),
  },
  {
    method: "POST",
    pattern: /^\/api\/people$/,
    name: "/api/people",
    auth: true,
    handler: async ({ request, env, ctx, user }) =>
      json(await addPerson(env.DB, user, ctx.now, await readJsonObject(request)), 201),
  },
  {
    method: "PATCH",
    pattern: new RegExp(`^/api/people/${PERSON_ID}$`),
    name: "/api/people/:id",
    auth: true,
    handler: async ({ request, env, params, user }) =>
      json(await renamePerson(env.DB, user, Number(params[0]), await readJsonObject(request))),
  },
  {
    method: "DELETE",
    pattern: new RegExp(`^/api/people/${PERSON_ID}/sessions$`),
    name: "/api/people/:id/sessions",
    auth: true,
    handler: async ({ env, params, user }) => {
      await signOutEverywhere(env.DB, user, Number(params[0]));
      return noContent();
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/recipes$/,
    name: "/api/recipes",
    auth: true,
    handler: async ({ url, ctx }) =>
      json(url.searchParams.get("deleted") === "1" ? await listDeleted(ctx) : await listRecipes(ctx, url.searchParams.get("q"))),
  },
  {
    method: "POST",
    pattern: /^\/api\/recipes$/,
    name: "/api/recipes",
    auth: true,
    handler: async ({ request, ctx }) => {
      const { status, recipe } = await createRecipe(ctx, await readJsonObject(request));
      return json({ recipe }, status);
    },
  },
  {
    method: "GET",
    pattern: new RegExp(`^/api/recipes/${ID}$`),
    name: "/api/recipes/:id",
    auth: true,
    handler: async ({ url, params, ctx }) =>
      json(
        url.searchParams.get("fields") === "meta"
          ? { meta: await getRecipeMeta(ctx, params[0] as string) }
          : { recipe: await getRecipe(ctx, params[0] as string) },
      ),
  },
  {
    method: "PATCH",
    pattern: new RegExp(`^/api/recipes/${ID}$`),
    name: "/api/recipes/:id",
    auth: true,
    handler: async ({ request, params, ctx }) =>
      json(await patchRecipe(ctx, params[0] as string, await readJsonObject(request))),
  },
  {
    method: "DELETE",
    pattern: new RegExp(`^/api/recipes/${ID}$`),
    name: "/api/recipes/:id",
    auth: true,
    handler: async ({ params, ctx }) => {
      await deleteRecipe(ctx, params[0] as string);
      return noContent();
    },
  },
  {
    method: "POST",
    pattern: new RegExp(`^/api/recipes/${ID}/restore$`),
    name: "/api/recipes/:id/restore",
    auth: true,
    handler: async ({ params, ctx }) => json(await restoreRecipe(ctx, params[0] as string)),
  },
  ...(["ingredient", "step"] as const).flatMap((kind): Route[] => [
    {
      method: "POST",
      pattern: new RegExp(`^/api/recipes/${ID}/${kind}s$`),
      name: `/api/recipes/:id/${kind}s`,
      auth: true,
      handler: async ({ request, params, ctx }) => {
        const { status, row, updated_at } = await createRow(ctx, kind, params[0] as string, await readJsonObject(request));
        return json({ [kind]: row, updated_at }, status);
      },
    },
    {
      method: "PATCH",
      pattern: new RegExp(`^/api/${kind}s/${ID}$`),
      name: `/api/${kind}s/:id`,
      auth: true,
      handler: async ({ request, params, ctx }) =>
        json(await patchRow(ctx, kind, params[0] as string, await readJsonObject(request))),
    },
    {
      method: "DELETE",
      pattern: new RegExp(`^/api/${kind}s/${ID}$`),
      name: `/api/${kind}s/:id`,
      auth: true,
      handler: async ({ params, ctx }) => {
        await deleteRow(ctx, kind, params[0] as string);
        return noContent();
      },
    },
  ]),
  {
    method: "GET",
    pattern: /^\/api\/export$/,
    name: "/api/export",
    auth: true,
    handler: async ({ ctx }) => {
      const file = await exportAll(ctx);
      const day = file.exported_at.slice(0, 10);
      return json(file, 200, { "Content-Disposition": `attachment; filename="ba-recipes-${day}.json"` });
    },
  },
];

async function signIn({ request, env, ctx }: RouteInput): Promise<Response> {
  const secret = requirePassphrase(env);
  const body = await readJsonObject(request);
  const submitted = body.passphrase;
  if (typeof submitted !== "string" || submitted.length === 0 || submitted.length > 512) {
    throw new HttpError(400, "bad_request");
  }
  const ipHash = await hashIp(secret, clientIp(request));
  await throwIfLockedOut(env, ipHash, ctx.now);
  // Leading and trailing spaces are a common slip on phone keyboards.
  if (!(await passphraseMatches(submitted.trim(), secret.trim()))) {
    await failedAttempt(env, ipHash, ctx.now);
    const nowLocked = await lockedUntil(env, ipHash, ctx.now);
    return json({ error: "wrong_passphrase", locked: nowLocked !== null }, 401);
  }
  // The passphrase belongs to the owner; everyone else signs in with a link.
  const owner = await env.DB.prepare("SELECT id, name FROM users WHERE is_owner = 1").first<{ id: number; name: string }>();
  if (!owner) throw new HttpError(503, "not_configured");
  const session = await startSession(env, secret, owner.id, ctx.now);
  await env.DB.batch([session.statement, env.DB.prepare("DELETE FROM login_attempts WHERE ip_hash = ?").bind(ipHash)]);
  const user: SessionUser = { id: owner.id, name: owner.name, is_owner: true };
  return json({ signed_in: true, user }, 200, { "Set-Cookie": session.cookie });
}

/**
 * Signs in with a one-time link. The token arrives in a JSON body (the app
 * reads it from the link's #fragment), so it never appears in a URL that a
 * server, proxy or Referer header could record.
 */
async function signInWithLink({ request, env, ctx }: RouteInput): Promise<Response> {
  const secret = requirePassphrase(env);
  const body = await readJsonObject(request);
  const ipHash = await hashIp(secret, clientIp(request));
  await throwIfLockedOut(env, ipHash, ctx.now);
  const tokenHash = await linkTokenHash(body.token);
  const person = tokenHash ? await consumeLink(env.DB, tokenHash, ctx.now) : null;
  if (!person) {
    await failedAttempt(env, ipHash, ctx.now);
    throw new HttpError(410, "link_expired");
  }
  const session = await startSession(env, secret, person.id, ctx.now);
  await session.statement.run();
  return json({ signed_in: true, user: person }, 200, { "Set-Cookie": session.cookie });
}

async function signOut({ request, env }: RouteInput): Promise<Response> {
  const value = readCookie(request, SESSION_COOKIE);
  const secret = env.PASSPHRASE;
  if (value && typeof secret === "string") {
    const tokenHash = await verifyCookieValue(secret, value);
    if (tokenHash) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  return noContent({ "Set-Cookie": clearedSessionCookie() });
}

function isD1Error(err: unknown): err is Error {
  return err instanceof Error && /D1_|SQLITE|database/i.test(`${err.name} ${err.message}`);
}

function isQuotaError(err: Error): boolean {
  return /limit|exceeded|quota/i.test(err.message);
}

export async function handleApi(request: Request, env: Env): Promise<{ response: Response; routeName: string }> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase() === "HEAD" ? "GET" : request.method.toUpperCase();
  const pathMatches = routes.filter((r) => r.pattern.test(url.pathname));
  const route = pathMatches.find((r) => r.method === method);
  let refreshedCookie: string | undefined;
  let response: Response;
  try {
    if (!route) {
      throw pathMatches.length > 0
        ? new HttpError(405, "method_not_allowed", { Allow: [...new Set(pathMatches.map((r) => r.method))].join(", ") })
        : new HttpError(404, "not_found");
    }
    // SEC-8: state-changing requests must come from this app's own origin.
    if (method !== "GET" && request.headers.get("Origin") !== url.origin) {
      throw new HttpError(403, "forbidden");
    }
    const now = Date.now();
    // Unauthenticated routes get a placeholder person with no recipes (id 0
    // is never a users.id); none of them reads recipes.
    let user: SessionUser = { id: 0, name: "", is_owner: false };
    if (route.auth) {
      const session = await requireSession(request, env, now);
      refreshedCookie = session.refreshedCookie;
      user = session.user;
    }
    const params = (url.pathname.match(route.pattern) ?? []).slice(1).map((p) => p.toLowerCase());
    const ctx: Ctx = {
      db: env.DB,
      now,
      clientId: sanitizeClientId(request.headers.get("X-Client-Id")),
      userId: user.id,
    };
    response = await route.handler({ request, env, url, params, ctx, user });
  } catch (err) {
    if (err instanceof HttpError) {
      response = errorResponse(err);
    } else if (isD1Error(err)) {
      response = errorResponse(
        isQuotaError(err)
          ? new HttpError(503, "quota", { "Retry-After": "3600" })
          : new HttpError(503, "unavailable", { "Retry-After": "5" }),
      );
    } else {
      response = errorResponse(new HttpError(500, "unavailable"));
    }
  }
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(API_SECURITY_HEADERS)) headers.set(k, v);
  if (refreshedCookie && !headers.has("Set-Cookie")) headers.append("Set-Cookie", refreshedCookie);
  return {
    response: new Response(request.method.toUpperCase() === "HEAD" ? null : response.body, {
      status: response.status,
      headers,
    }),
    routeName: route?.name ?? "unmatched",
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/api") {
      return env.ASSETS.fetch(request);
    }
    const started = Date.now();
    const { response, routeName } = await handleApi(request, env);
    // SEC-13: route template, method, status and duration only.
    console.log(
      JSON.stringify({ route: routeName, method: request.method, status: response.status, ms: Date.now() - started }),
    );
    return response;
  },

  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await purge(env.DB, Date.now());
  },
} satisfies ExportedHandler<Env>;

