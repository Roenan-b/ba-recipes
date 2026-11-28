/**
 * Pure edits to a recipe held in the editor. Each returns the new recipe and
 * the save-queue operations that make the same change on the server, so the
 * screen and the server can never drift apart. Unit-tested in Node.
 */
import { planInsert, planMove } from "../shared/position";
import type { Ingredient, Recipe, Step } from "../shared/types";
import { LIMITS } from "../shared/validation";
import type { Op, RowKind } from "./queueCore";

export type Row = Ingredient | Step;

export interface EditResult {
  recipe: Recipe;
  ops: Op[];
}

export function listKey(kind: RowKind): "ingredients" | "steps" {
  return kind === "ingredient" ? "ingredients" : "steps";
}

export function rowsOf(recipe: Recipe, kind: RowKind): Row[] {
  return recipe[listKey(kind)];
}

function withRows(recipe: Recipe, kind: RowKind, rows: Row[]): Recipe {
  return { ...recipe, [listKey(kind)]: [...rows].sort((a, b) => a.position - b.position) } as Recipe;
}

export function blankFields(kind: RowKind): Record<string, string> {
  return kind === "ingredient" ? { amount: "", name: "", note: "" } : { text: "" };
}

/** Inserts a row so it ends up at `index`. Returns null when the list is full. */
export function insertRow(
  recipe: Recipe,
  kind: RowKind,
  index: number,
  id: string,
  initial: Record<string, string> = {},
): EditResult | null {
  const rows = rowsOf(recipe, kind);
  if (rows.length >= LIMITS.rowsPerList) return null;
  const plan = planInsert(rows, index);
  const ops: Op[] = plan.updates.map((u) => ({
    type: "patchRow",
    kind,
    id: u.id,
    recipeId: recipe.id,
    body: { position: u.position },
  }));
  const moved = rows.map((row) => {
    const u = plan.updates.find((p) => p.id === row.id);
    return u ? { ...row, position: u.position } : row;
  });
  const fields = { ...blankFields(kind), ...initial };
  const row = { id, position: plan.position, ...fields } as Row;
  ops.push({ type: "createRow", kind, id, recipeId: recipe.id, body: { position: plan.position, ...fields } });
  return { recipe: withRows(recipe, kind, [...moved, row]), ops };
}

export function updateRow(recipe: Recipe, kind: RowKind, id: string, field: string, value: string): EditResult {
  const rows = rowsOf(recipe, kind).map((row) => (row.id === id ? ({ ...row, [field]: value } as Row) : row));
  return {
    recipe: withRows(recipe, kind, rows),
    ops: [{ type: "patchRow", kind, id, recipeId: recipe.id, body: { [field]: value } }],
  };
}

export function removeRow(recipe: Recipe, kind: RowKind, id: string): EditResult & { index: number; removed: Row | null } {
  const rows = rowsOf(recipe, kind);
  const index = rows.findIndex((r) => r.id === id);
  const removed = rows[index] ?? null;
  if (!removed) return { recipe, ops: [], index: -1, removed: null };
  return {
    recipe: withRows(
      recipe,
      kind,
      rows.filter((r) => r.id !== id),
    ),
    ops: [{ type: "deleteRow", kind, id, recipeId: recipe.id }],
    index,
    removed,
  };
}

export function moveRow(recipe: Recipe, kind: RowKind, from: number, to: number): EditResult {
  const rows = rowsOf(recipe, kind);
  const updates = planMove(rows, from, to);
  const moved = rows.map((row) => {
    const u = updates.find((p) => p.id === row.id);
    return u ? { ...row, position: u.position } : row;
  });
  return {
    recipe: withRows(recipe, kind, moved),
    ops: updates.map((u) => ({ type: "patchRow", kind, id: u.id, recipeId: recipe.id, body: { position: u.position } })),
  };
}

/** The text fields of a row, without id and position, for Undo. */
export function rowText(row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key !== "id" && key !== "position" && typeof value === "string") out[key] = value;
  }
  return out;
}

export function hasText(row: Row): boolean {
  return Object.values(rowText(row)).some((v) => v.trim() !== "");
}

/** A blank row to type into when she arrives on step 2 or 3 with an empty list (SRS 3.1). */
export function withStarterRow(recipe: Recipe, step: number, newId: () => string): EditResult | null {
  if (step === 2 && recipe.ingredients.length === 0) return insertRow(recipe, "ingredient", 0, newId());
  if (step === 3 && recipe.steps.length === 0) return insertRow(recipe, "step", 0, newId());
  return null;
}
