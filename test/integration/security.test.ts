import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handleApi } from "../../src/worker/index";
import { addIngredient, addStep, buildRequest, call, callJson, countingEnv, createRecipe, ORIGIN, signIn } from "./helpers";

const SOME_ID = "0b8f4a52-6b5e-4c39-9a64-3c1f0f2d9e11";

/** Every authenticated route in SRS 5.4, plus the helper routes. */
const AUTH_ROUTES: [string, string, unknown?][] = [
  ["GET", "/api/session"],
  ["GET", "/api/recipes"],
  ["GET", "/api/recipes?q=thit"],
  ["GET", "/api/recipes?deleted=1"],
  ["POST", "/api/recipes", { name: "Phở" }],
  ["GET", `/api/recipes/${SOME_ID}`],
  ["GET", `/api/recipes/${SOME_ID}?fields=meta`],
  ["PATCH", `/api/recipes/${SOME_ID}`, { name: "x" }],
  ["DELETE", `/api/recipes/${SOME_ID}`],
  ["POST", `/api/recipes/${SOME_ID}/restore`],
  ["POST", `/api/recipes/${SOME_ID}/ingredients`, { name: "x" }],
  ["PATCH", `/api/ingredients/${SOME_ID}`, { name: "x" }],
  ["DELETE", `/api/ingredients/${SOME_ID}`],
  ["POST", `/api/recipes/${SOME_ID}/steps`, { text: "x" }],
  ["PATCH", `/api/steps/${SOME_ID}`, { text: "x" }],
  ["DELETE", `/api/steps/${SOME_ID}`],
  ["GET", "/api/export"],
];

const FORGED_COOKIES = [
  // Right shape, random bytes, so the MAC does not verify.
  "__Host-session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA",
  "__Host-session=not-a-token",
  "__Host-session=",
  "other=1",
];

describe("T-10 / SEC-6: authentication on every route", () => {
  for (const [method, path, body] of AUTH_ROUTES) {
    it(`${method} ${path} returns 401 without a cookie and runs no D1 query`, async () => {
      const { env: counted, count } = countingEnv();
      const { response } = await handleApi(buildRequest(path, { method, body }), counted);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "not_signed_in" });
      expect(count()).toBe(0);
    });

    it(`${method} ${path} returns 401 with forged cookies and runs no D1 query`, async () => {
      for (const cookie of FORGED_COOKIES) {
        const { env: counted, count } = countingEnv();
        const { response } = await handleApi(buildRequest(path, { method, body, cookie }), counted);
        expect(response.status).toBe(401);
        expect(count()).toBe(0);
      }
    });
  }

  it("a well-formed cookie for a session that is not in D1 is rejected", async () => {
    const cookie = await signIn();
    await env.DB.prepare("DELETE FROM sessions").run();
    expect((await call("/api/recipes", { cookie })).status).toBe(401);
  });
});

describe("T-13 / SEC-8: cross-origin writes", () => {
  it("rejects state-changing requests from another origin, or with no Origin, even when signed in", async () => {
    const cookie = await signIn();
    const recipe = await createRecipe(cookie, "Canh chua");
    const writes: [string, string, unknown?][] = [
      ["POST", "/api/recipes", { name: "Evil" }],
      ["PATCH", `/api/recipes/${recipe.id}`, { name: "Evil" }],
      ["DELETE", `/api/recipes/${recipe.id}`],
      ["POST", `/api/recipes/${recipe.id}/ingredients`, { name: "Evil" }],
      ["DELETE", "/api/session"],
    ];
    for (const [method, path, body] of writes) {
      for (const origin of ["https://evil.example", "null", null]) {
        const { env: counted, count } = countingEnv();
        const { response } = await handleApi(buildRequest(path, { method, body, cookie, origin }), counted);
        expect(response.status, `${method} ${path} from ${origin}`).toBe(403);
        expect(count()).toBe(0);
      }
    }
    // Sign-in from another site is refused too (login CSRF).
    const signInRes = await call("/api/session", {
      method: "POST",
      body: { passphrase: "x" },
      origin: "https://evil.example",
    });
    expect(signInRes.status).toBe(403);

    const { body } = await callJson<{ recipe: { name: string } }>(`/api/recipes/${recipe.id}`, { cookie });
    expect(body.recipe.name).toBe("Canh chua");
  });

  it("requires a JSON content type, which a cross-site HTML form cannot send", async () => {
    const cookie = await signIn();
    const res = await call("/api/recipes", {
      method: "POST",
      cookie,
      rawBody: "name=Evil",
      contentType: "application/x-www-form-urlencoded",
    });
    expect(res.status).toBe(415);
  });
});

describe("T-11 / SEC-7 / SEC-9: hostile text is stored literally", () => {
  it("keeps markup and SQL as plain text and leaves the tables intact", async () => {
    const cookie = await signIn();
    const xss = "<img src=x onerror=alert(1)>";
    const sqli = "'; DROP TABLE recipes;--";
    const recipe = await createRecipe(cookie, xss, { note: sqli });
    await addIngredient(cookie, recipe.id, { amount: sqli, name: xss, note: "\"quoted\" \\ backslash" });
    await addStep(cookie, recipe.id, { text: `${xss}\n${sqli}` });
    await callJson(`/api/recipes?q=${encodeURIComponent(sqli)}`, { cookie });

    const { body } = await callJson<{ recipe: { name: string; note: string; ingredients: { amount: string; name: string; note: string }[]; steps: { text: string }[] } }>(
      `/api/recipes/${recipe.id}`,
      { cookie },
    );
    expect(body.recipe.name).toBe(xss);
    expect(body.recipe.note).toBe(sqli);
    expect(body.recipe.ingredients[0]).toMatchObject({ amount: sqli, name: xss, note: "\"quoted\" \\ backslash" });
    expect(body.recipe.steps[0]?.text).toBe(`${xss}\n${sqli}`);

    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('recipes', 'ingredients', 'steps', 'sessions', 'login_attempts')",
    ).all();
    expect(tables.results).toHaveLength(5);
  });
});

describe("SEC-10: input limits", () => {
  it("enforces field lengths and row counts", async () => {
    const cookie = await signIn();
    const tooLong = (n: number) => "á".repeat(n);
    expect((await call("/api/recipes", { method: "POST", cookie, body: { name: tooLong(121) } })).status).toBe(400);
    const okRecipe = await createRecipe(cookie, tooLong(120));

    const ingredientUrl = `/api/recipes/${okRecipe.id}/ingredients`;
    const stepUrl = `/api/recipes/${okRecipe.id}/steps`;
    for (const field of ["amount", "name", "note"]) {
      const res = await callJson(ingredientUrl, { method: "POST", cookie, body: { [field]: tooLong(201) } });
      expect(res.status).toBe(400);
      expect(res.body.field).toBe(field);
    }
    expect((await call(stepUrl, { method: "POST", cookie, body: { text: tooLong(2001) } })).status).toBe(400);
    expect((await call(stepUrl, { method: "POST", cookie, body: { text: tooLong(2000) } })).status).toBe(201);
    expect((await call(`/api/recipes/${okRecipe.id}`, { method: "PATCH", cookie, body: { note: tooLong(501) } })).status).toBe(400);

    for (let i = 0; i < 99; i++) await addStep(cookie, okRecipe.id, { text: `step ${i}` });
    const extra = await callJson(stepUrl, { method: "POST", cookie, body: { text: "one too many" } });
    expect(extra.status).toBe(409);
    expect(extra.body.error).toBe("too_many_rows");
  });

  it("rejects wrong types, bad ids, bad JSON and oversized bodies", async () => {
    const cookie = await signIn();
    const recipe = await createRecipe(cookie, "Chè");
    const cases: [string, string, Parameters<typeof call>[1]][] = [
      ["POST", "/api/recipes", { body: { name: 42 } }],
      ["POST", "/api/recipes", { body: { name: "   " } }],
      ["POST", "/api/recipes", { body: { name: "ok", id: "not-a-uuid" } }],
      ["POST", "/api/recipes", { rawBody: "{not json" }],
      ["POST", "/api/recipes", { rawBody: "[1,2,3]" }],
      ["PATCH", `/api/recipes/${recipe.id}`, { body: { status: "published" } }],
      ["PATCH", `/api/recipes/${recipe.id}`, { body: { last_step: 4 } }],
      ["POST", `/api/recipes/${recipe.id}/ingredients`, { body: { position: "first" } }],
      ["POST", `/api/recipes/${recipe.id}/steps`, { body: { text: "a\u0000b" } }],
    ];
    for (const [method, path, opts] of cases) {
      const res = await call(path, { method, cookie, ...opts });
      expect(res.status, `${method} ${path} ${JSON.stringify(opts)}`).toBe(400);
    }
    const huge = await call("/api/recipes", { method: "POST", cookie, rawBody: JSON.stringify({ name: "x", note: "y".repeat(70_000) }) });
    expect(huge.status).toBe(413);
  });
});

describe("SEC-11 / SEC-9: response headers and routing", () => {
  it("sets security headers on API responses, including errors", async () => {
    const cookie = await signIn();
    for (const res of [await call("/api/recipes", { cookie }), await call("/api/recipes")]) {
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
      expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("Content-Type")).toContain("application/json");
    }
  });

  it("returns 404 for unknown API paths and 405 for the wrong method", async () => {
    const cookie = await signIn();
    expect((await call("/api/nope", { cookie })).status).toBe(404);
    expect((await call(`/api/recipes/${SOME_ID}/nope`, { cookie })).status).toBe(404);
    const wrong = await call("/api/export", { method: "POST", cookie, body: {} });
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get("Allow")).toBe("GET");
  });

  it("uses the request's own origin for the Origin check", () => {
    expect(new URL(buildRequest("/api/recipes").url).origin).toBe(ORIGIN);
  });
});
