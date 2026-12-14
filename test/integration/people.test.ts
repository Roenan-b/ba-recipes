/**
 * Per-person accounts: owner-only people management, one-time sign-in links,
 * and isolation between people's recipes (no cross-account reads or writes).
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExportFile, Person, RecipeList } from "../../src/shared/types";
import { LIMITS } from "../../src/shared/validation";
import {
  addIngredient,
  addPerson,
  addStep,
  call,
  callJson,
  cookieFrom,
  createRecipe,
  freshIp,
  redeemLink,
  signIn,
  signInAsNewPerson,
} from "./helpers";

async function resetPeople(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ingredients"),
    env.DB.prepare("DELETE FROM steps"),
    env.DB.prepare("DELETE FROM recipes"),
    env.DB.prepare("DELETE FROM users WHERE is_owner = 0"),
    env.DB.prepare("DELETE FROM sign_in_links"),
  ]);
}

beforeEach(resetPeople);

describe("sign-in links", () => {
  it("the passphrase signs in the owner, and a link signs in the person it was made for", async () => {
    const owner = await signIn();
    expect((await callJson("/api/session", { cookie: owner })).body).toEqual({
      signed_in: true,
      user: { id: 1, name: "Roe", is_owner: true },
    });

    const { id, token } = await addPerson(owner, "Madison");
    const res = await redeemLink(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toMatch(/^__Host-session=[^;]+; Path=\/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax$/);
    expect(await res.json()).toEqual({ signed_in: true, user: { id, name: "Madison", is_owner: false } });

    const me = await callJson("/api/session", { cookie: cookieFrom(res) });
    expect(me.body).toEqual({ signed_in: true, user: { id, name: "Madison", is_owner: false } });
  });

  it("a link works only once", async () => {
    const owner = await signIn();
    const { token } = await addPerson(owner, "Madison");
    expect((await redeemLink(token)).status).toBe(200);
    const again = await callJson("/api/session/link", { method: "POST", body: { token }, ip: freshIp() });
    expect(again.status).toBe(410);
    expect(again.body).toEqual({ error: "link_expired" });
    expect(again.res.headers.get("Set-Cookie")).toBeNull();
  });

  it("an expired link is refused and removed", async () => {
    const owner = await signIn();
    const { token } = await addPerson(owner, "Madison");
    await env.DB.prepare("UPDATE sign_in_links SET expires_at = ?").bind(Date.now() - 1).run();
    expect((await redeemLink(token)).status).toBe(410);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM sign_in_links").first("n")).toBe(0);
  });

  it("stores only a hash of the link's secret", async () => {
    const owner = await signIn();
    const { token } = await addPerson(owner, "Madison");
    const { results } = await env.DB.prepare("SELECT token_hash FROM sign_in_links").all<{ token_hash: string }>();
    expect(results).toHaveLength(1);
    expect(results[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(results[0]?.token_hash).not.toContain(token);
  });

  it("malformed or made-up links count toward the sign-in lockout", async () => {
    const ip = freshIp();
    const made_up = "A".repeat(43);
    for (const token of ["", "not a token", 12345, made_up, made_up]) {
      const res = await callJson("/api/session/link", { method: "POST", body: { token }, ip });
      expect(res.status).toBe(410);
    }
    const owner = await signIn();
    const { token } = await addPerson(owner, "Madison");
    // Even a good link is refused while this client is locked out.
    const locked = await callJson("/api/session/link", { method: "POST", body: { token }, ip });
    expect(locked.status).toBe(429);
    expect(locked.body).toMatchObject({ error: "locked_out" });
  });

  it("requires the app's own origin, like every other state-changing request", async () => {
    const owner = await signIn();
    const { token } = await addPerson(owner, "Madison");
    const res = await call("/api/session/link", { method: "POST", body: { token }, origin: "https://evil.example" });
    expect(res.status).toBe(403);
    // The link was not used up by the refused request.
    expect((await redeemLink(token)).status).toBe(200);
  });

  it("keeps only the newest three unused links per person", async () => {
    const owner = await signIn();
    const { id, token: first } = await addPerson(owner, "Madison");
    const tokens = [first];
    for (let i = 0; i < 3; i++) {
      const link = await callJson<{ token: string }>("/api/sign-in-links", {
        method: "POST",
        cookie: owner,
        body: { person_id: id },
      });
      tokens.push(link.body.token);
    }
    expect((await redeemLink(tokens[0] as string)).status).toBe(410);
    for (const token of tokens.slice(1)) expect((await redeemLink(token)).status).toBe(200);
  });

  it("anyone can make a link for their own other devices", async () => {
    const owner = await signIn();
    const madison = await signInAsNewPerson(owner, "Madison");
    const link = await callJson<{ person_id: number; token: string; expires_at: number }>("/api/sign-in-links", {
      method: "POST",
      cookie: madison.cookie,
      body: {},
    });
    expect(link.status).toBe(201);
    expect(link.body.person_id).toBe(madison.id);
    expect(link.body.expires_at - Date.now()).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000);
    const res = await redeemLink(link.body.token);
    expect((await res.json()) as unknown).toMatchObject({ user: { id: madison.id } });
  });
});

describe("people (owner only)", () => {
  it("the owner lists people with how many devices each has signed in", async () => {
    const owner = await signIn();
    const madison = await signInAsNewPerson(owner, "  Madison  ");
    const { body } = await callJson<{ people: Person[] }>("/api/people", { cookie: owner });
    expect(body.people.map((p) => [p.name, p.is_owner, p.devices])).toEqual([
      ["Roe", true, expect.any(Number) as number],
      ["Madison", false, 1],
    ]);
    expect(body.people[1]?.id).toBe(madison.id);
  });

  it("someone who is not the owner cannot see or manage people", async () => {
    const owner = await signIn();
    const madison = await signInAsNewPerson(owner, "Madison");
    const other = await addPerson(owner, "Cousin");
    const c = madison.cookie;
    expect((await call("/api/people", { cookie: c })).status).toBe(403);
    expect((await call("/api/people", { method: "POST", cookie: c, body: { name: "Intruder" } })).status).toBe(403);
    expect((await call(`/api/people/${other.id}`, { method: "PATCH", cookie: c, body: { name: "x" } })).status).toBe(403);
    expect((await call(`/api/people/1/sessions`, { method: "DELETE", cookie: c })).status).toBe(403);
    expect((await call("/api/sign-in-links", { method: "POST", cookie: c, body: { person_id: other.id } })).status).toBe(403);
    expect((await call("/api/sign-in-links", { method: "POST", cookie: c, body: { person_id: 1 } })).status).toBe(403);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first("n")).toBe(3);
  });

  it("validates names and person ids", async () => {
    const owner = await signIn();
    expect((await call("/api/people", { method: "POST", cookie: owner, body: { name: "   " } })).status).toBe(400);
    expect(
      (await call("/api/people", { method: "POST", cookie: owner, body: { name: "x".repeat(LIMITS.personName + 1) } })).status,
    ).toBe(400);
    expect((await call("/api/sign-in-links", { method: "POST", cookie: owner, body: { person_id: "1" } })).status).toBe(400);
    expect((await call("/api/sign-in-links", { method: "POST", cookie: owner, body: { person_id: 9999 } })).status).toBe(404);
    expect((await call("/api/people/9999", { method: "PATCH", cookie: owner, body: { name: "x" } })).status).toBe(404);
  });

  it("the owner can rename a person", async () => {
    const owner = await signIn();
    const madison = await signInAsNewPerson(owner, "Madi");
    const res = await callJson(`/api/people/${madison.id}`, { method: "PATCH", cookie: owner, body: { name: "Madison" } });
    expect(res.status).toBe(200);
    expect((await callJson("/api/session", { cookie: madison.cookie })).body).toMatchObject({ user: { name: "Madison" } });
  });

  it("signing a person out everywhere ends their sessions and cancels their links", async () => {
    const owner = await signIn();
    const madison = await signInAsNewPerson(owner, "Madison");
    const spare = await callJson<{ token: string }>("/api/sign-in-links", {
      method: "POST",
      cookie: owner,
      body: { person_id: madison.id },
    });
    expect((await call(`/api/people/${madison.id}/sessions`, { method: "DELETE", cookie: owner })).status).toBe(204);
    expect((await call("/api/recipes", { cookie: madison.cookie })).status).toBe(401);
    expect((await redeemLink(spare.body.token)).status).toBe(410);
    // The owner is still signed in.
    expect((await call("/api/recipes", { cookie: owner })).status).toBe(200);
  });

  it(`refuses more than ${LIMITS.people} people`, async () => {
    const owner = await signIn();
    for (let i = 1; i < LIMITS.people; i++) {
      expect((await call("/api/people", { method: "POST", cookie: owner, body: { name: `P${i}` } })).status).toBe(201);
    }
    const over = await callJson("/api/people", { method: "POST", cookie: owner, body: { name: "One too many" } });
    expect(over.status).toBe(409);
    expect(over.body).toEqual({ error: "conflict", reason: "too_many_people" });
  });
});

describe("each person sees and changes only their own recipes", () => {
  async function twoPeopleWithARecipe() {
    const owner = await signIn();
    const recipe = await createRecipe(owner, "Phở bò", { note: "Ba's" });
    const ingredient = await addIngredient(owner, recipe.id, { amount: "1 kg", name: "xương bò" });
    const step = await addStep(owner, recipe.id, { text: "Simmer the bones." });
    const madison = await signInAsNewPerson(owner, "Madison");
    const exportOf = async (cookie: string) => (await callJson<ExportFile>("/api/export", { cookie })).body.recipes;
    return { owner, madison: madison.cookie, recipe, ingredient, step, exportOf };
  }

  it("lists, search, deleted list and export show only the signed-in person's recipes", async () => {
    const { owner, madison, exportOf } = await twoPeopleWithARecipe();
    await createRecipe(madison, "Chè ba màu");
    const mine = (await callJson<RecipeList>("/api/recipes", { cookie: madison })).body;
    expect([...mine.drafts, ...mine.recipes].map((r) => r.name)).toEqual(["Chè ba màu"]);
    const search = (await callJson<RecipeList>("/api/recipes?q=pho", { cookie: madison })).body;
    expect([...search.drafts, ...search.recipes]).toEqual([]);
    expect((await exportOf(madison)).map((r) => r.name)).toEqual(["Chè ba màu"]);
    expect((await exportOf(owner)).map((r) => r.name)).toEqual(["Phở bò"]);
  });

  it("another person's recipe, ingredients and steps look like they do not exist", async () => {
    const { owner, madison, recipe, ingredient, step, exportOf } = await twoPeopleWithARecipe();
    const before = await exportOf(owner);
    const c = madison;
    const statuses = [
      (await call(`/api/recipes/${recipe.id}`, { cookie: c })).status,
      (await call(`/api/recipes/${recipe.id}?fields=meta`, { cookie: c })).status,
      (await call(`/api/recipes/${recipe.id}`, { method: "PATCH", cookie: c, body: { name: "Hijacked" } })).status,
      (await call(`/api/recipes/${recipe.id}`, { method: "PATCH", cookie: c, body: { status: "finished" } })).status,
      (await call(`/api/recipes/${recipe.id}/ingredients`, { method: "POST", cookie: c, body: { name: "x" } })).status,
      (await call(`/api/recipes/${recipe.id}/steps`, { method: "POST", cookie: c, body: { text: "x" } })).status,
      (await call(`/api/ingredients/${ingredient.id}`, { method: "PATCH", cookie: c, body: { name: "x" } })).status,
      (await call(`/api/ingredients/${ingredient.id}`, { method: "DELETE", cookie: c })).status,
      (await call(`/api/steps/${step.id}`, { method: "PATCH", cookie: c, body: { text: "x", position: 99 } })).status,
      (await call(`/api/steps/${step.id}`, { method: "DELETE", cookie: c })).status,
      (await call(`/api/recipes/${recipe.id}`, { method: "DELETE", cookie: c })).status,
    ];
    expect(statuses).toEqual(Array(statuses.length).fill(404));
    expect(await exportOf(owner)).toEqual(before);
  });

  it("another person cannot see or restore a deleted recipe", async () => {
    const { owner, madison, recipe } = await twoPeopleWithARecipe();
    expect((await call(`/api/recipes/${recipe.id}`, { method: "DELETE", cookie: owner })).status).toBe(204);
    const deleted = await callJson<{ deleted: unknown[] }>("/api/recipes?deleted=1", { cookie: madison });
    expect(deleted.body.deleted).toEqual([]);
    expect((await call(`/api/recipes/${recipe.id}/restore`, { method: "POST", cookie: madison })).status).toBe(404);
    expect((await call(`/api/recipes/${recipe.id}/restore`, { method: "POST", cookie: owner })).status).toBe(200);
  });

  it("reusing another person's recipe or row id is a conflict and changes nothing of theirs", async () => {
    const { owner, madison, recipe, ingredient, exportOf } = await twoPeopleWithARecipe();
    const before = await exportOf(owner);
    const taken = await call("/api/recipes", { method: "POST", cookie: madison, body: { id: recipe.id, name: "Mine now" } });
    expect(taken.status).toBe(409);
    const own = await createRecipe(madison, "Gỏi cuốn");
    const row = await call(`/api/recipes/${own.id}/ingredients`, {
      method: "POST",
      cookie: madison,
      body: { id: ingredient.id, name: "tôm" },
    });
    expect(row.status).toBe(409);
    expect(await exportOf(owner)).toEqual(before);
  });

  it("the database refuses a recipe without an owner, or a change of owner", async () => {
    const { recipe } = await twoPeopleWithARecipe();
    await expect(
      env.DB.prepare("INSERT INTO recipes (id, name, created_at, updated_at) VALUES ('x', 'x', 0, 0)").run(),
    ).rejects.toThrow(/user_id is required/);
    await expect(env.DB.prepare("UPDATE recipes SET user_id = 2 WHERE id = ?").bind(recipe.id).run()).rejects.toThrow(
      /cannot change/,
    );
  });
});
