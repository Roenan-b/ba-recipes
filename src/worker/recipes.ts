/**
 * Recipe, ingredient and step handlers (SRS 5.4).
 *
 * Every value reaches SQL through prepared statements and .bind() (SEC-7).
 * Every query is scoped to the signed-in person (ctx.userId): a recipe, or a
 * row of a recipe, that belongs to someone else behaves as if it did not
 * exist (404), so ids of other people's recipes are neither readable nor
 * changeable.
 * The only interpolated SQL fragments are column and table names taken from
 * the fixed ROW_KINDS table below, never from the request.
 */
import { DELETED_RETENTION_DAYS } from "../shared/config";
import { buildSearchText, escapeLike, fold } from "../shared/fold";
import type {
  DeletedRecipe,
  ExportFile,
  Ingredient,
  Recipe,
  RecipeList,
  RecipeMeta,
  RecipeSummary,
  Step,
} from "../shared/types";
import {
  LIMITS,
  ValidationError,
  optionalId,
  optionalLastStep,
  optionalPosition,
  optionalStatus,
  optionalText,
  requiredName,
} from "../shared/validation";
import { HttpError, badRequest } from "./http";

export const RETENTION_MS = DELETED_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface Ctx {
  db: D1Database;
  now: number;
  clientId: string;
  /** The signed-in person. */
  userId: number;
}

const SUMMARY_COLUMNS = "id, name, note, status, last_step, created_at, updated_at";

function validated<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ValidationError) throw badRequest(err);
    throw err;
  }
}

const collator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });

export async function listRecipes(ctx: Ctx, rawQuery: string | null): Promise<RecipeList> {
  const query = fold((rawQuery ?? "").slice(0, LIMITS.searchQuery));
  const statement = query
    ? ctx.db
        .prepare(
          `SELECT ${SUMMARY_COLUMNS} FROM recipes
           WHERE user_id = ? AND deleted_at IS NULL AND search_text LIKE ? ESCAPE '\\'`,
        )
        .bind(ctx.userId, `%${escapeLike(query)}%`)
    : ctx.db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM recipes WHERE user_id = ? AND deleted_at IS NULL`).bind(ctx.userId);
  const { results } = await statement.all<RecipeSummary>();
  const drafts = results
    .filter((r) => r.status === "draft")
    .sort((a, b) => b.updated_at - a.updated_at);
  const recipes = results
    .filter((r) => r.status === "finished")
    .sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
  return { drafts, recipes };
}

export async function listDeleted(ctx: Ctx): Promise<{ deleted: DeletedRecipe[] }> {
  const { results } = await ctx.db
    .prepare(
      "SELECT id, name, status, deleted_at FROM recipes WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at > ? ORDER BY deleted_at DESC",
    )
    .bind(ctx.userId, ctx.now - RETENTION_MS)
    .all<DeletedRecipe>();
  return { deleted: results };
}

async function findSummary(ctx: Ctx, id: string): Promise<RecipeSummary | null> {
  return ctx.db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM recipes WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
    .bind(id, ctx.userId)
    .first<RecipeSummary>();
}

export async function createRecipe(
  ctx: Ctx,
  body: Record<string, unknown>,
): Promise<{ status: number; recipe: RecipeSummary }> {
  const { id, name, note } = validated(() => ({
    id: optionalId(body) ?? crypto.randomUUID(),
    name: requiredName(body, "name", LIMITS.recipeName),
    note: optionalText(body, "note", LIMITS.recipeNote) ?? "",
  }));
  const result = await ctx.db
    .prepare(
      `INSERT INTO recipes (id, user_id, name, note, status, last_step, search_text, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, 'draft', 1, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    )
    .bind(id, ctx.userId, name, note, buildSearchText(name, []), ctx.now, ctx.now, ctx.clientId)
    .run();
  const recipe = await findSummary(ctx, id);
  // A retried create (same client-generated id) returns the existing draft.
  // An id already used by someone else, or by a deleted recipe, is a conflict.
  if (!recipe) throw new HttpError(409, "conflict");
  return { status: result.meta.changes > 0 ? 201 : 200, recipe };
}

export async function getRecipe(ctx: Ctx, id: string): Promise<Recipe> {
  const [recipeRes, ingredientsRes, stepsRes] = await ctx.db.batch([
    ctx.db
      .prepare(`SELECT ${SUMMARY_COLUMNS}, updated_by FROM recipes WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
      .bind(id, ctx.userId),
    ctx.db
      .prepare(
        `SELECT i.id AS id, i.position AS position, i.amount AS amount, i.name AS name, i.note AS note
         FROM ingredients i JOIN recipes r ON r.id = i.recipe_id
         WHERE i.recipe_id = ? AND r.user_id = ? ORDER BY i.position`,
      )
      .bind(id, ctx.userId),
    ctx.db
      .prepare(
        `SELECT s.id AS id, s.position AS position, s.text AS text
         FROM steps s JOIN recipes r ON r.id = s.recipe_id
         WHERE s.recipe_id = ? AND r.user_id = ? ORDER BY s.position`,
      )
      .bind(id, ctx.userId),
  ]);
  const recipe = (recipeRes?.results[0] as (RecipeSummary & { updated_by: string }) | undefined) ?? null;
  if (!recipe) throw new HttpError(404, "not_found");
  return {
    ...recipe,
    ingredients: (ingredientsRes?.results ?? []) as Ingredient[],
    steps: (stepsRes?.results ?? []) as Step[],
  };
}

export async function getRecipeMeta(ctx: Ctx, id: string): Promise<RecipeMeta> {
  const meta = await ctx.db
    .prepare("SELECT id, updated_at, updated_by FROM recipes WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(id, ctx.userId)
    .first<RecipeMeta>();
  if (!meta) throw new HttpError(404, "not_found");
  return meta;
}

async function ingredientNames(ctx: Ctx, recipeId: string): Promise<{ id: string; name: string }[]> {
  const { results } = await ctx.db
    .prepare("SELECT id, name FROM ingredients WHERE recipe_id = ? ORDER BY position")
    .bind(recipeId)
    .all<{ id: string; name: string }>();
  return results;
}

export async function patchRecipe(
  ctx: Ctx,
  id: string,
  body: Record<string, unknown>,
): Promise<{ recipe: RecipeSummary }> {
  const changes = validated(() => ({
    name: optionalText(body, "name", LIMITS.recipeName),
    note: optionalText(body, "note", LIMITS.recipeNote),
    status: optionalStatus(body),
    last_step: optionalLastStep(body),
  }));
  const existing = await findSummary(ctx, id);
  if (!existing) throw new HttpError(404, "not_found");

  const finalName = changes.name ?? existing.name;
  const finalStatus = changes.status ?? existing.status;
  if (finalStatus === "finished" && finalName.trim().length === 0) {
    throw badRequest(new ValidationError("name", "is required to finish"));
  }

  const sets: string[] = [];
  const values: unknown[] = [];
  if (changes.name !== undefined) {
    const names = await ingredientNames(ctx, id);
    sets.push("name = ?", "search_text = ?");
    values.push(changes.name, buildSearchText(changes.name, names.map((n) => n.name)));
  }
  if (changes.note !== undefined) {
    sets.push("note = ?");
    values.push(changes.note);
  }
  if (changes.status !== undefined) {
    sets.push("status = ?");
    values.push(changes.status);
  }
  if (changes.last_step !== undefined) {
    sets.push("last_step = ?");
    values.push(changes.last_step);
  }
  if (sets.length === 0) return { recipe: existing };

  // Moving between steps (last_step only) is not a content change, so it does
  // not mark the recipe as updated on other devices.
  const contentChanged =
    changes.name !== undefined || changes.note !== undefined || changes.status !== undefined;
  if (contentChanged) {
    sets.push("updated_at = ?", "updated_by = ?");
    values.push(ctx.now, ctx.clientId);
  }

  const statements = [
    ctx.db
      .prepare(`UPDATE recipes SET ${sets.join(", ")} WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
      .bind(...values, id, ctx.userId),
  ];
  if (changes.status === "finished") {
    // SRS 3.2: empty rows are dropped on Finish instead of blocking her.
    statements.push(
      ctx.db
        .prepare(
          "DELETE FROM ingredients WHERE recipe_id = ? AND trim(amount) = '' AND trim(name) = '' AND trim(note) = ''",
        )
        .bind(id),
      ctx.db.prepare("DELETE FROM steps WHERE recipe_id = ? AND trim(text) = ''").bind(id),
    );
  }
  await ctx.db.batch(statements);
  const recipe = await findSummary(ctx, id);
  if (!recipe) throw new HttpError(404, "not_found");
  return { recipe };
}

export async function deleteRecipe(ctx: Ctx, id: string): Promise<void> {
  const result = await ctx.db
    .prepare("UPDATE recipes SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(ctx.now, id, ctx.userId)
    .run();
  if (result.meta.changes === 0) throw new HttpError(404, "not_found");
}

export async function restoreRecipe(ctx: Ctx, id: string): Promise<{ recipe: RecipeSummary }> {
  const result = await ctx.db
    .prepare(
      "UPDATE recipes SET deleted_at = NULL, updated_at = ?, updated_by = ? WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL AND deleted_at > ?",
    )
    .bind(ctx.now, ctx.clientId, id, ctx.userId, ctx.now - RETENTION_MS)
    .run();
  if (result.meta.changes === 0) throw new HttpError(404, "not_found");
  const recipe = await findSummary(ctx, id);
  if (!recipe) throw new HttpError(404, "not_found");
  return { recipe };
}

/* ---------- ingredient and step rows ---------- */

interface RowKind {
  table: "ingredients" | "steps";
  /** Text columns and their maximum lengths. */
  fields: Record<string, number>;
  columns: string;
  /** Whether the row's `name` feeds recipes.search_text. */
  affectsSearch: boolean;
}

export const ROW_KINDS: Record<"ingredient" | "step", RowKind> = {
  ingredient: {
    table: "ingredients",
    fields: { amount: LIMITS.ingredientField, name: LIMITS.ingredientField, note: LIMITS.ingredientField },
    columns: "id, position, amount, name, note",
    affectsSearch: true,
  },
  step: {
    table: "steps",
    fields: { text: LIMITS.stepText },
    columns: "id, position, text",
    affectsSearch: false,
  },
};

function readRowFields(kind: RowKind, body: Record<string, unknown>): Record<string, string | undefined> {
  return validated(() =>
    Object.fromEntries(Object.entries(kind.fields).map(([field, max]) => [field, optionalText(body, field, max)])),
  );
}

function touchRecipe(ctx: Ctx, recipeId: string, searchText?: string): D1PreparedStatement {
  return searchText === undefined
    ? ctx.db
        .prepare("UPDATE recipes SET updated_at = ?, updated_by = ? WHERE id = ? AND user_id = ?")
        .bind(ctx.now, ctx.clientId, recipeId, ctx.userId)
    : ctx.db
        .prepare("UPDATE recipes SET updated_at = ?, updated_by = ?, search_text = ? WHERE id = ? AND user_id = ?")
        .bind(ctx.now, ctx.clientId, searchText, recipeId, ctx.userId);
}

async function liveRecipe(ctx: Ctx, recipeId: string): Promise<{ name: string }> {
  const recipe = await ctx.db
    .prepare("SELECT name FROM recipes WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(recipeId, ctx.userId)
    .first<{ name: string }>();
  if (!recipe) throw new HttpError(404, "not_found");
  return recipe;
}

export async function createRow(
  ctx: Ctx,
  kindName: "ingredient" | "step",
  recipeId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; row: Record<string, unknown>; updated_at: number }> {
  const kind = ROW_KINDS[kindName];
  const { id, position, fields } = validated(() => ({
    id: optionalId(body) ?? crypto.randomUUID(),
    position: optionalPosition(body),
    fields: readRowFields(kind, body),
  }));
  const recipe = await liveRecipe(ctx, recipeId);

  // Idempotent retry of a create that already reached the server.
  const existing = await ctx.db
    .prepare(`SELECT recipe_id, ${kind.columns} FROM ${kind.table} WHERE id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  if (existing) {
    if (existing.recipe_id !== recipeId) throw new HttpError(409, "conflict");
    const { recipe_id: _ignored, ...row } = existing;
    return { status: 200, row, updated_at: ctx.now };
  }

  const stats = await ctx.db
    .prepare(`SELECT COUNT(*) AS n, MAX(position) AS maxPos FROM ${kind.table} WHERE recipe_id = ?`)
    .bind(recipeId)
    .first<{ n: number; maxPos: number | null }>();
  if ((stats?.n ?? 0) >= LIMITS.rowsPerList) throw new HttpError(409, "too_many_rows");

  const finalPosition = position ?? (stats?.maxPos ?? 0) + 1;
  const names = Object.keys(kind.fields);
  const values = names.map((f) => fields[f] ?? "");
  let searchText: string | undefined;
  if (kind.affectsSearch && (fields.name ?? "") !== "") {
    const existingNames = await ingredientNames(ctx, recipeId);
    searchText = buildSearchText(recipe.name, [...existingNames.map((n) => n.name), fields.name ?? ""]);
  }
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO ${kind.table} (id, recipe_id, position, ${names.join(", ")}) VALUES (?, ?, ?, ${names
          .map(() => "?")
          .join(", ")})`,
      )
      .bind(id, recipeId, finalPosition, ...values),
    touchRecipe(ctx, recipeId, searchText),
  ]);
  const row: Record<string, unknown> = { id, position: finalPosition };
  names.forEach((f, i) => (row[f] = values[i]));
  return { status: 201, row, updated_at: ctx.now };
}

async function rowRecipeId(ctx: Ctx, kind: RowKind, rowId: string): Promise<{ recipe_id: string; recipe_name: string }> {
  const found = await ctx.db
    .prepare(
      `SELECT t.recipe_id AS recipe_id, r.name AS recipe_name FROM ${kind.table} t
       JOIN recipes r ON r.id = t.recipe_id WHERE t.id = ? AND r.user_id = ? AND r.deleted_at IS NULL`,
    )
    .bind(rowId, ctx.userId)
    .first<{ recipe_id: string; recipe_name: string }>();
  if (!found) throw new HttpError(404, "not_found");
  return found;
}

export async function patchRow(
  ctx: Ctx,
  kindName: "ingredient" | "step",
  rowId: string,
  body: Record<string, unknown>,
): Promise<{ updated_at: number }> {
  const kind = ROW_KINDS[kindName];
  const { position, fields } = validated(() => ({
    position: optionalPosition(body),
    fields: readRowFields(kind, body),
  }));
  const sets: string[] = [];
  const values: unknown[] = [];
  if (position !== undefined) {
    sets.push("position = ?");
    values.push(position);
  }
  for (const [field, value] of Object.entries(fields)) {
    if (value !== undefined) {
      sets.push(`${field} = ?`);
      values.push(value);
    }
  }
  if (sets.length === 0) throw new HttpError(400, "bad_request");

  const { recipe_id: recipeId, recipe_name: recipeName } = await rowRecipeId(ctx, kind, rowId);
  let searchText: string | undefined;
  if (kind.affectsSearch && fields.name !== undefined) {
    const names = await ingredientNames(ctx, recipeId);
    searchText = buildSearchText(
      recipeName,
      names.map((n) => (n.id === rowId ? (fields.name as string) : n.name)),
    );
  }
  await ctx.db.batch([
    ctx.db
      .prepare(`UPDATE ${kind.table} SET ${sets.join(", ")} WHERE id = ? AND recipe_id = ?`)
      .bind(...values, rowId, recipeId),
    touchRecipe(ctx, recipeId, searchText),
  ]);
  return { updated_at: ctx.now };
}

export async function deleteRow(ctx: Ctx, kindName: "ingredient" | "step", rowId: string): Promise<void> {
  const kind = ROW_KINDS[kindName];
  const { recipe_id: recipeId, recipe_name: recipeName } = await rowRecipeId(ctx, kind, rowId);
  let searchText: string | undefined;
  if (kind.affectsSearch) {
    const names = await ingredientNames(ctx, recipeId);
    searchText = buildSearchText(
      recipeName,
      names.filter((n) => n.id !== rowId).map((n) => n.name),
    );
  }
  await ctx.db.batch([
    ctx.db.prepare(`DELETE FROM ${kind.table} WHERE id = ? AND recipe_id = ?`).bind(rowId, recipeId),
    touchRecipe(ctx, recipeId, searchText),
  ]);
}

/* ---------- export and housekeeping ---------- */

export async function exportAll(ctx: Ctx): Promise<ExportFile> {
  const [recipesRes, ingredientsRes, stepsRes] = await ctx.db.batch([
    ctx.db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM recipes WHERE user_id = ? AND deleted_at IS NULL`).bind(ctx.userId),
    ctx.db
      .prepare(
        `SELECT i.recipe_id AS recipe_id, i.id AS id, i.position AS position, i.amount AS amount, i.name AS name, i.note AS note
         FROM ingredients i JOIN recipes r ON r.id = i.recipe_id
         WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY i.recipe_id, i.position`,
      )
      .bind(ctx.userId),
    ctx.db
      .prepare(
        `SELECT s.recipe_id AS recipe_id, s.id AS id, s.position AS position, s.text AS text
         FROM steps s JOIN recipes r ON r.id = s.recipe_id
         WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY s.recipe_id, s.position`,
      )
      .bind(ctx.userId),
  ]);
  const byRecipe = <T extends { recipe_id: string }>(rows: T[]) => {
    const map = new Map<string, Omit<T, "recipe_id">[]>();
    for (const { recipe_id, ...rest } of rows) {
      const list = map.get(recipe_id) ?? [];
      list.push(rest);
      map.set(recipe_id, list);
    }
    return map;
  };
  const ingredients = byRecipe((ingredientsRes?.results ?? []) as (Ingredient & { recipe_id: string })[]);
  const steps = byRecipe((stepsRes?.results ?? []) as (Step & { recipe_id: string })[]);
  const recipes = ((recipesRes?.results ?? []) as RecipeSummary[])
    .sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id))
    .map((r) => ({
      ...r,
      ingredients: (ingredients.get(r.id) ?? []) as Ingredient[],
      steps: (steps.get(r.id) ?? []) as Step[],
    }));
  return {
    format: "ba-recipes-export",
    version: 1,
    exported_at: new Date(ctx.now).toISOString(),
    recipes,
  };
}

/** Daily Cron Trigger: hard-delete expired soft deletes, sessions, sign-in links and sign-in attempts. */
export async function purge(db: D1Database, now: number): Promise<void> {
  const cutoff = now - RETENTION_MS;
  await db.batch([
    db.prepare(
      "DELETE FROM ingredients WHERE recipe_id IN (SELECT id FROM recipes WHERE deleted_at IS NOT NULL AND deleted_at <= ?)",
    ).bind(cutoff),
    db.prepare(
      "DELETE FROM steps WHERE recipe_id IN (SELECT id FROM recipes WHERE deleted_at IS NOT NULL AND deleted_at <= ?)",
    ).bind(cutoff),
    db.prepare("DELETE FROM recipes WHERE deleted_at IS NOT NULL AND deleted_at <= ?").bind(cutoff),
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM sign_in_links WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM login_attempts WHERE attempted_at <= ?").bind(now - 24 * 60 * 60 * 1000),
  ]);
}
