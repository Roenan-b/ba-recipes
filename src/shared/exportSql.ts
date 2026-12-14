import { buildSearchText } from "./fold";
import { isPlainObject, isUuid } from "./validation";
import type { ExportFile, ExportedRecipe } from "./types";

/**
 * Turns an export file (FR-10) back into SQL statements that recreate every
 * recipe, ingredient and step for one person (T-8, restore from export). The
 * recipe ids in the file must not already exist in the target database.
 * Each export file holds one person's recipes, so the caller names the person
 * (users.id) the recipes are restored to.
 *
 * The output is meant for `wrangler d1 execute --file`, which cannot take
 * bound parameters, so values are written as SQL literals: text is quoted
 * with single quotes doubled, numbers must be finite. Nothing here runs
 * inside the Worker.
 */
export function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`Not a finite number: ${value}`);
  return String(value);
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string") throw new Error(`${where} must be text`);
  return value;
}

function num(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${where} must be a number`);
  return value;
}

function id(value: unknown, where: string): string {
  if (!isUuid(value)) throw new Error(`${where} must be a UUID`);
  return value;
}

export function parseExportFile(raw: unknown): ExportFile {
  if (!isPlainObject(raw) || raw.format !== "ba-recipes-export" || raw.version !== 1) {
    throw new Error("Not a Ba's Recipes export file (format/version mismatch)");
  }
  if (!Array.isArray(raw.recipes)) throw new Error("recipes must be an array");
  return raw as unknown as ExportFile;
}

function recipeStatements(r: ExportedRecipe, i: number, userId: number): string[] {
  const where = `recipes[${i}]`;
  const recipeId = id(r.id, `${where}.id`);
  const status = r.status === "finished" ? "finished" : "draft";
  const lastStep = [1, 2, 3].includes(r.last_step) ? r.last_step : 1;
  if (!Array.isArray(r.ingredients) || !Array.isArray(r.steps)) {
    throw new Error(`${where} must have ingredients and steps arrays`);
  }
  const name = text(r.name, `${where}.name`);
  const ingredientNames = r.ingredients.map((ing, j) => text(ing.name, `${where}.ingredients[${j}].name`));
  const out = [
    `INSERT INTO recipes (id, user_id, name, note, status, last_step, search_text, created_at, updated_at, updated_by, deleted_at) VALUES (${[
      sqlText(recipeId),
      sqlNumber(userId),
      sqlText(name),
      sqlText(text(r.note, `${where}.note`)),
      sqlText(status),
      sqlNumber(lastStep),
      sqlText(buildSearchText(name, ingredientNames)),
      sqlNumber(num(r.created_at, `${where}.created_at`)),
      sqlNumber(num(r.updated_at, `${where}.updated_at`)),
      sqlText(""),
      "NULL",
    ].join(", ")});`,
  ];
  r.ingredients.forEach((ing, j) => {
    const w = `${where}.ingredients[${j}]`;
    out.push(
      `INSERT INTO ingredients (id, recipe_id, position, amount, name, note) VALUES (${[
        sqlText(id(ing.id, `${w}.id`)),
        sqlText(recipeId),
        sqlNumber(num(ing.position, `${w}.position`)),
        sqlText(text(ing.amount, `${w}.amount`)),
        sqlText(text(ing.name, `${w}.name`)),
        sqlText(text(ing.note, `${w}.note`)),
      ].join(", ")});`,
    );
  });
  r.steps.forEach((step, j) => {
    const w = `${where}.steps[${j}]`;
    out.push(
      `INSERT INTO steps (id, recipe_id, position, text) VALUES (${[
        sqlText(id(step.id, `${w}.id`)),
        sqlText(recipeId),
        sqlNumber(num(step.position, `${w}.position`)),
        sqlText(text(step.text, `${w}.text`)),
      ].join(", ")});`,
    );
  });
  return out;
}

/** Returns one SQL statement per row, in an order that satisfies foreign keys. */
export function exportToSql(file: ExportFile, userId: number): string[] {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error("The person's id must be a positive whole number");
  return file.recipes.flatMap((r, i) => recipeStatements(r, i, userId));
}
