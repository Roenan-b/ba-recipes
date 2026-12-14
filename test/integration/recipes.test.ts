import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../../src/worker/index";
import { exportToSql, parseExportFile } from "../../src/shared/exportSql";
import type { ExportFile, Recipe, RecipeList, RecipeMeta } from "../../src/shared/types";
import { addIngredient, addStep, call, callJson, createRecipe, signIn } from "./helpers";

const DEVICE_A = "11111111-1111-4111-8111-111111111111";
const DEVICE_B = "22222222-2222-4222-8222-222222222222";

async function getRecipe(cookie: string, id: string): Promise<Recipe> {
  const { status, body } = await callJson<{ recipe: Recipe }>(`/api/recipes/${id}`, { cookie });
  expect(status).toBe(200);
  return body.recipe;
}

async function list(cookie: string, q?: string): Promise<RecipeList> {
  const path = q === undefined ? "/api/recipes" : `/api/recipes?q=${encodeURIComponent(q)}`;
  const { status, body } = await callJson<RecipeList>(path, { cookie });
  expect(status).toBe(200);
  return body;
}

async function finish(cookie: string, id: string) {
  return callJson(`/api/recipes/${id}`, { method: "PATCH", cookie, body: { status: "finished" } });
}

describe("POST /api/recipes", () => {
  it("creates a draft immediately from a dish name (FR-2, SRS 3.1 step 2)", async () => {
    const cookie = await signIn();
    const { status, body } = await callJson<{ recipe: Recipe }>("/api/recipes", {
      method: "POST",
      cookie,
      body: { name: "Canh chua", note: "Ba made this every Tết" },
    });
    expect(status).toBe(201);
    expect(body.recipe).toMatchObject({ name: "Canh chua", note: "Ba made this every Tết", status: "draft", last_step: 1 });
    expect((await list(cookie)).drafts.map((d) => d.id)).toContain(body.recipe.id);
  });

  it("is idempotent for a client-generated id, so an offline retry never duplicates", async () => {
    const cookie = await signIn();
    const id = crypto.randomUUID();
    const first = await call("/api/recipes", { method: "POST", cookie, body: { id, name: "Bánh xèo" } });
    const again = await call("/api/recipes", { method: "POST", cookie, body: { id, name: "Bánh xèo" } });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM recipes WHERE id = ?").bind(id).first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it("refuses to reuse the id of a deleted recipe", async () => {
    const cookie = await signIn();
    const recipe = await createRecipe(cookie, "Xôi");
    await call(`/api/recipes/${recipe.id}`, { method: "DELETE", cookie });
    const res = await call("/api/recipes", { method: "POST", cookie, body: { id: recipe.id, name: "Xôi" } });
    expect(res.status).toBe(409);
  });
});

describe("GET /api/recipes", () => {
  it("lists drafts first (newest first) and finished recipes alphabetically, accents included (FR-6, FR-7)", async () => {
    const cookie = await signIn();
    await env.DB.prepare("DELETE FROM recipes").run();
    for (const name of ["Zucchini xào", "Bún bò Huế", "Bánh xèo", "canh chua", "Ếch chiên"]) {
      const r = await createRecipe(cookie, name);
      await finish(cookie, r.id);
    }
    const older = await createRecipe(cookie, "Draft one");
    await env.DB.prepare("UPDATE recipes SET updated_at = updated_at - 60000 WHERE id = ?").bind(older.id).run();
    const newer = await createRecipe(cookie, "Draft two");

    const result = await list(cookie);
    expect(result.drafts.map((d) => d.id)).toEqual([newer.id, older.id]);
    expect(result.recipes.map((r) => r.name)).toEqual(["Bánh xèo", "Bún bò Huế", "canh chua", "Ếch chiên", "Zucchini xào"]);
  });

  it("T-6: finds recipes by dish or ingredient name without accents", async () => {
    const cookie = await signIn();
    const thit = await createRecipe(cookie, "Thịt kho trứng");
    await addIngredient(cookie, thit.id, { amount: "3 tbsp", name: "nước mắm" });
    await addIngredient(cookie, thit.id, { amount: "a handful", name: "đường thốt nốt" });
    await finish(cookie, thit.id);
    const other = await createRecipe(cookie, "Chè chuối");
    await addIngredient(cookie, other.id, { name: "coconut milk" });

    const ids = async (q: string) => {
      const r = await list(cookie, q);
      return [...r.drafts, ...r.recipes].map((x) => x.id);
    };
    expect(await ids("nuoc mam")).toEqual([thit.id]);
    expect(await ids("NƯỚC MẮM")).toEqual([thit.id]);
    expect(await ids("thit")).toEqual([thit.id]);
    expect(await ids("duong")).toEqual([thit.id]);
    expect(await ids("coconut")).toEqual([other.id]);
    expect(await ids("mam duong")).toEqual([]); // never matches across two ingredients
    expect(await ids("%")).toEqual([]); // LIKE wildcards are literal
    expect(await ids("_")).toEqual([]);

    const recipe = await getRecipe(cookie, thit.id);
    expect(recipe.name).toBe("Thịt kho trứng");
    expect(recipe.ingredients.map((i) => i.name)).toEqual(["nước mắm", "đường thốt nốt"]);
  });

  it("keeps search in step with ingredient edits, deletes and dish renames", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Gỏi cuốn");
    const ing = await addIngredient(cookie, r.id, { name: "tôm" });
    expect((await list(cookie, "tom")).drafts.map((d) => d.id)).toContain(r.id);

    await call(`/api/ingredients/${ing.id}`, { method: "PATCH", cookie, body: { name: "bánh tráng" } });
    expect((await list(cookie, "tom")).drafts.map((d) => d.id)).not.toContain(r.id);
    expect((await list(cookie, "banh trang")).drafts.map((d) => d.id)).toContain(r.id);

    await call(`/api/ingredients/${ing.id}`, { method: "DELETE", cookie });
    expect((await list(cookie, "banh trang")).drafts.map((d) => d.id)).not.toContain(r.id);

    await call(`/api/recipes/${r.id}`, { method: "PATCH", cookie, body: { name: "Chả giò" } });
    expect((await list(cookie, "cha gio")).drafts.map((d) => d.id)).toContain(r.id);
    expect((await list(cookie, "goi")).drafts.map((d) => d.id)).not.toContain(r.id);
  });
});

describe("GET and PATCH /api/recipes/:id", () => {
  it("returns the recipe with ingredients and steps in position order", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Phở bò");
    await addIngredient(cookie, r.id, { name: "second", position: 2 });
    await addIngredient(cookie, r.id, { name: "first", position: 1 });
    await addStep(cookie, r.id, { text: "Char the onions" });
    await addStep(cookie, r.id, { text: "Simmer the bones" });
    const recipe = await getRecipe(cookie, r.id);
    expect(recipe.ingredients.map((i) => i.name)).toEqual(["first", "second"]);
    expect(recipe.steps.map((s) => s.text)).toEqual(["Char the onions", "Simmer the bones"]);
  });

  it("returns 404 for a recipe that does not exist", async () => {
    const cookie = await signIn();
    expect((await call(`/api/recipes/${crypto.randomUUID()}`, { cookie })).status).toBe(404);
  });

  it("updates name, note and last_step (FR-5, FR-6)", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Bò kho");
    const { status, body } = await callJson<{ recipe: Recipe }>(`/api/recipes/${r.id}`, {
      method: "PATCH",
      cookie,
      body: { name: "Bò kho bánh mì", note: "Sunday breakfast", last_step: 2 },
    });
    expect(status).toBe(200);
    expect(body.recipe).toMatchObject({ name: "Bò kho bánh mì", note: "Sunday breakfast", last_step: 2 });
  });

  it("allows an empty name while drafting but requires one to finish", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Cơm tấm");
    expect((await call(`/api/recipes/${r.id}`, { method: "PATCH", cookie, body: { name: "" } })).status).toBe(200);
    const blocked = await finish(cookie, r.id);
    expect(blocked.status).toBe(400);
    expect(blocked.body.field).toBe("name");
  });

  it("moving between steps does not mark the recipe as changed on other devices", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Bánh cuốn");
    await env.DB.prepare("UPDATE recipes SET updated_at = 1000 WHERE id = ?").bind(r.id).run();
    await call(`/api/recipes/${r.id}`, { method: "PATCH", cookie, body: { last_step: 3 }, clientId: DEVICE_B });
    const meta = await callJson<{ meta: RecipeMeta }>(`/api/recipes/${r.id}?fields=meta`, { cookie });
    expect(meta.body.meta.updated_at).toBe(1000);
  });

  it("drops empty ingredient and step rows on Finish (SRS 3.2)", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Chả cá");
    await addIngredient(cookie, r.id, { name: "fish" });
    await addIngredient(cookie, r.id, { amount: " ", name: "", note: "" });
    await addIngredient(cookie, r.id, { amount: "a handful", name: "" }); // kept: she typed something
    await addStep(cookie, r.id, { text: "Fry it" });
    await addStep(cookie, r.id, { text: "   " });
    const done = await finish(cookie, r.id);
    expect(done.status).toBe(200);
    const recipe = await getRecipe(cookie, r.id);
    expect(recipe.status).toBe("finished");
    expect(recipe.ingredients.map((i) => i.amount)).toEqual(["", "a handful"]);
    expect(recipe.steps.map((s) => s.text)).toEqual(["Fry it"]);
    expect((await list(cookie)).recipes.map((x) => x.id)).toContain(r.id);
  });

  it("records which device made the last change (SRS 3.2, two devices)", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Lẩu");
    await call(`/api/recipes/${r.id}`, { method: "PATCH", cookie, body: { note: "from A" }, clientId: DEVICE_A });
    let meta = (await callJson<{ meta: RecipeMeta }>(`/api/recipes/${r.id}?fields=meta`, { cookie })).body.meta;
    expect(meta.updated_by).toBe(DEVICE_A);
    const ing = await addIngredient(cookie, r.id, { name: "broth" });
    await call(`/api/ingredients/${ing.id}`, { method: "PATCH", cookie, body: { amount: "2 L" }, clientId: DEVICE_B });
    meta = (await callJson<{ meta: RecipeMeta }>(`/api/recipes/${r.id}?fields=meta`, { cookie })).body.meta;
    expect(meta.updated_by).toBe(DEVICE_B);
  });
});

describe("ingredient and step rows (FR-3, FR-4)", () => {
  it("creates, edits and deletes ingredient rows with free-text amounts", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Bún chả");
    const ing = await addIngredient(cookie, r.id, { amount: "to taste", name: "fish sauce", note: "Ba's brand" });
    expect(ing.position).toBe(1);
    const patched = await callJson(`/api/ingredients/${ing.id}`, { method: "PATCH", cookie, body: { amount: "a splash" } });
    expect(patched.status).toBe(200);
    expect(typeof patched.body.updated_at).toBe("number");
    expect((await getRecipe(cookie, r.id)).ingredients[0]).toMatchObject({ amount: "a splash", name: "fish sauce", note: "Ba's brand" });
    expect((await call(`/api/ingredients/${ing.id}`, { method: "DELETE", cookie })).status).toBe(204);
    expect((await getRecipe(cookie, r.id)).ingredients).toHaveLength(0);
    expect((await call(`/api/ingredients/${ing.id}`, { method: "DELETE", cookie })).status).toBe(404);
  });

  it("rejects an empty PATCH", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Súp");
    const step = await addStep(cookie, r.id, { text: "Boil" });
    expect((await call(`/api/steps/${step.id}`, { method: "PATCH", cookie, body: {} })).status).toBe(400);
  });

  it("T-5: inserts a step between two others and moves an ingredient up, writing only the moved row", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Cá kho tộ");
    const s1 = await addStep(cookie, r.id, { text: "one" });
    const s2 = await addStep(cookie, r.id, { text: "two" });
    const s3 = await addStep(cookie, r.id, { text: "three" });
    const inserted = await addStep(cookie, r.id, { text: "two and a half", position: 2.5 });
    const i1 = await addIngredient(cookie, r.id, { name: "fish" });
    const i2 = await addIngredient(cookie, r.id, { name: "caramel" });
    const i3 = await addIngredient(cookie, r.id, { name: "pepper" });

    // Move "pepper" up one place: its new position is the midpoint of fish and caramel.
    await call(`/api/ingredients/${i3.id}`, { method: "PATCH", cookie, body: { position: 1.5 } });

    const recipe = await getRecipe(cookie, r.id);
    expect(recipe.steps.map((s) => s.text)).toEqual(["one", "two", "two and a half", "three"]);
    expect(recipe.steps.map((s) => s.position)).toEqual([1, 2, 2.5, 3]);
    expect(recipe.ingredients.map((i) => i.name)).toEqual(["fish", "pepper", "caramel"]);
    expect(recipe.ingredients.find((i) => i.id === i1.id)?.position).toBe(1);
    expect(recipe.ingredients.find((i) => i.id === i2.id)?.position).toBe(2);
    expect([s1, s2, s3, inserted].length).toBe(4);
  });

  it("creates rows idempotently and refuses an id that belongs to another recipe", async () => {
    const cookie = await signIn();
    const a = await createRecipe(cookie, "A");
    const b = await createRecipe(cookie, "B");
    const id = crypto.randomUUID();
    const first = await call(`/api/recipes/${a.id}/steps`, { method: "POST", cookie, body: { id, text: "x" } });
    const retry = await call(`/api/recipes/${a.id}/steps`, { method: "POST", cookie, body: { id, text: "x" } });
    const wrong = await call(`/api/recipes/${b.id}/steps`, { method: "POST", cookie, body: { id, text: "x" } });
    expect([first.status, retry.status, wrong.status]).toEqual([201, 200, 409]);
  });

  it("returns 404 for rows of a recipe that does not exist", async () => {
    const cookie = await signIn();
    const missing = crypto.randomUUID();
    expect((await call(`/api/recipes/${missing}/ingredients`, { method: "POST", cookie, body: { name: "x" } })).status).toBe(404);
    expect((await call(`/api/steps/${missing}`, { method: "PATCH", cookie, body: { text: "x" } })).status).toBe(404);
  });
});

describe("T-7 / FR-9: delete and restore", () => {
  it("moves a recipe to Recently deleted and restores it with every row", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Bánh bò");
    const ing = await addIngredient(cookie, r.id, { name: "rice flour" });
    await addStep(cookie, r.id, { text: "Steam" });
    await finish(cookie, r.id);

    expect((await call(`/api/recipes/${r.id}`, { method: "DELETE", cookie })).status).toBe(204);
    expect((await list(cookie)).recipes.map((x) => x.id)).not.toContain(r.id);
    expect((await call(`/api/recipes/${r.id}`, { cookie })).status).toBe(404);
    expect((await call(`/api/ingredients/${ing.id}`, { method: "PATCH", cookie, body: { name: "x" } })).status).toBe(404);
    expect((await call(`/api/recipes/${r.id}`, { method: "DELETE", cookie })).status).toBe(404);

    const deleted = await callJson<{ deleted: { id: string; name: string }[] }>("/api/recipes?deleted=1", { cookie });
    expect(deleted.body.deleted.map((d) => d.id)).toContain(r.id);

    const restored = await callJson<{ recipe: Recipe }>(`/api/recipes/${r.id}/restore`, { method: "POST", cookie });
    expect(restored.status).toBe(200);
    const recipe = await getRecipe(cookie, r.id);
    expect(recipe.status).toBe("finished");
    expect(recipe.ingredients.map((i) => i.name)).toEqual(["rice flour"]);
    expect(recipe.steps.map((s) => s.text)).toEqual(["Steam"]);
    expect((await call(`/api/recipes/${r.id}/restore`, { method: "POST", cookie })).status).toBe(404);
  });

  it("cannot restore a recipe deleted more than 30 days ago", async () => {
    const cookie = await signIn();
    const r = await createRecipe(cookie, "Old one");
    await call(`/api/recipes/${r.id}`, { method: "DELETE", cookie });
    await env.DB.prepare("UPDATE recipes SET deleted_at = ? WHERE id = ?").bind(Date.now() - 31 * 86_400_000, r.id).run();
    const deleted = await callJson<{ deleted: { id: string }[] }>("/api/recipes?deleted=1", { cookie });
    expect(deleted.body.deleted.map((d) => d.id)).not.toContain(r.id);
    expect((await call(`/api/recipes/${r.id}/restore`, { method: "POST", cookie })).status).toBe(404);
  });

  it("the daily cron hard-deletes only recipes deleted more than 30 days ago, plus expired sessions", async () => {
    const cookie = await signIn();
    const old = await createRecipe(cookie, "Purge me");
    await addIngredient(cookie, old.id, { name: "gone" });
    await addStep(cookie, old.id, { text: "gone" });
    const recent = await createRecipe(cookie, "Keep me");
    await call(`/api/recipes/${old.id}`, { method: "DELETE", cookie });
    await call(`/api/recipes/${recent.id}`, { method: "DELETE", cookie });
    await env.DB.prepare("UPDATE recipes SET deleted_at = ? WHERE id = ?").bind(Date.now() - 31 * 86_400_000, old.id).run();
    await env.DB.prepare("UPDATE recipes SET deleted_at = ? WHERE id = ?").bind(Date.now() - 29 * 86_400_000, recent.id).run();
    await env.DB.prepare("INSERT INTO sessions VALUES ('expired', 1, 0, 1, 0)").run();

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ cron: "17 10 * * *" }), env, ctx);
    await waitOnExecutionContext(ctx);

    const remaining = await env.DB.prepare("SELECT id FROM recipes WHERE id IN (?, ?)").bind(old.id, recent.id).all<{ id: string }>();
    expect(remaining.results.map((x) => x.id)).toEqual([recent.id]);
    const orphans = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM ingredients WHERE recipe_id = ?1) + (SELECT COUNT(*) FROM steps WHERE recipe_id = ?1) AS n",
    )
      .bind(old.id)
      .first<{ n: number }>();
    expect(orphans?.n).toBe(0);
    expect(await env.DB.prepare("SELECT 1 FROM sessions WHERE token_hash = 'expired'").first()).toBeNull();
  });
});

describe("FR-10 / T-8 / NFR-4: export", () => {
  it("downloads every live recipe as UTF-8 JSON with rows in order", async () => {
    const cookie = await signIn();
    await env.DB.prepare("DELETE FROM recipes").run();
    const r = await createRecipe(cookie, "Thịt kho trứng", { note: "Tết" });
    await addIngredient(cookie, r.id, { amount: "3 muỗng", name: "nước mắm" });
    await addStep(cookie, r.id, { text: "Kho thịt với nước dừa.\nThêm trứng." });
    const gone = await createRecipe(cookie, "Deleted dish");
    await call(`/api/recipes/${gone.id}`, { method: "DELETE", cookie });

    const res = await call("/api/export", { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="ba-recipes-\d{4}-\d{2}-\d{2}\.json"$/);
    const raw = await res.text();
    expect(raw).toContain("Thịt kho trứng"); // raw UTF-8, not \u escapes
    const file = JSON.parse(raw) as ExportFile;
    expect(file.format).toBe("ba-recipes-export");
    expect(file.recipes.map((x) => x.name)).toEqual(["Thịt kho trứng"]);
    expect(file.recipes[0]?.ingredients[0]).toMatchObject({ amount: "3 muỗng", name: "nước mắm" });
    expect(file.recipes[0]?.steps[0]?.text).toBe("Kho thịt với nước dừa.\nThêm trứng.");
  });

  it("T-8: an export imported into an empty database matches exactly", async () => {
    const cookie = await signIn();
    await env.DB.prepare("DELETE FROM recipes").run();
    const a = await createRecipe(cookie, "Bánh chưng", { note: "It's for Tết; don't skip the 'lá dong'" });
    await addIngredient(cookie, a.id, { amount: "1 kg", name: "gạo nếp", note: "soaked overnight" });
    await addIngredient(cookie, a.id, { amount: "", name: "đậu xanh", note: "" });
    await addStep(cookie, a.id, { text: "Wrap.\nBoil 10 hours." });
    await finish(cookie, a.id);
    const b = await createRecipe(cookie, "Draft <b>bold</b>");
    await addStep(cookie, b.id, { text: "'; DROP TABLE steps;--", position: 0.5 });

    const before = (await callJson<ExportFile>("/api/export", { cookie })).body;
    const statements = exportToSql(parseExportFile(JSON.parse(JSON.stringify(before))), 1);

    await env.DB.batch([
      env.DB.prepare("DELETE FROM ingredients"),
      env.DB.prepare("DELETE FROM steps"),
      env.DB.prepare("DELETE FROM recipes"),
    ]);
    expect((await callJson<ExportFile>("/api/export", { cookie })).body.recipes).toHaveLength(0);

    await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
    const after = (await callJson<ExportFile>("/api/export", { cookie })).body;
    expect(after.recipes).toEqual(before.recipes);

    const counts = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM recipes) AS r, (SELECT COUNT(*) FROM ingredients) AS i, (SELECT COUNT(*) FROM steps) AS s",
    ).first();
    expect(counts).toEqual({ r: 2, i: 2, s: 2 });
    // Search still works after import, because search_text is rebuilt.
    expect((await list(cookie, "dau xanh")).recipes.map((x) => x.id)).toEqual([a.id]);
  });
});
