/**
 * Pure logic for the autosave queue (FR-5, SRS 3.2, SRS 5.2 step 5).
 * No browser APIs here, so it is unit-tested in Node.
 *
 * Every edit becomes an operation. Operations for the same row or recipe are
 * coalesced, so a burst of keystrokes turns into one PATCH with only the
 * changed fields, and a row that is created and removed before it was ever
 * sent produces no request at all.
 */
import type { Ingredient, Recipe, Step } from "../shared/types";

export type RowKind = "ingredient" | "step";

export type Op =
  | { type: "createRecipe"; id: string; body: { name: string; note?: string } }
  | { type: "patchRecipe"; id: string; body: Record<string, unknown> }
  | { type: "createRow"; kind: RowKind; id: string; recipeId: string; body: Record<string, unknown> }
  | { type: "patchRow"; kind: RowKind; id: string; recipeId: string; body: Record<string, unknown> }
  | { type: "deleteRow"; kind: RowKind; id: string; recipeId: string };

const CREATE_RECIPE_FIELDS = new Set(["name", "note"]);

function sameEntity(a: Op, b: Op): boolean {
  const aRow = a.type === "createRow" || a.type === "patchRow" || a.type === "deleteRow";
  const bRow = b.type === "createRow" || b.type === "patchRow" || b.type === "deleteRow";
  return a.id === b.id && aRow === bRow;
}

/** Returns a new queue with `op` added, merged where possible. */
export function enqueue(queue: readonly Op[], op: Op): Op[] {
  const next = [...queue];

  if (op.type === "deleteRow") {
    const hadCreate = next.some((o) => o.type === "createRow" && o.id === op.id);
    const filtered = next.filter((o) => !sameEntity(o, op));
    return hadCreate ? filtered : [...filtered, op];
  }

  if (op.type === "patchRow" || op.type === "patchRecipe") {
    // Merge into the latest pending op for the same entity, if it can take the fields.
    for (let i = next.length - 1; i >= 0; i--) {
      const existing = next[i] as Op;
      if (!sameEntity(existing, op)) continue;
      if (existing.type === "deleteRow") break;
      if (existing.type === "patchRow" || existing.type === "patchRecipe" || existing.type === "createRow") {
        next[i] = { ...existing, body: { ...existing.body, ...op.body } } as Op;
        return next;
      }
      if (existing.type === "createRecipe") {
        const fits = Object.keys(op.body).every((k) => CREATE_RECIPE_FIELDS.has(k));
        if (fits) {
          next[i] = { ...existing, body: { ...existing.body, ...op.body } as { name: string; note?: string } };
          return next;
        }
      }
      break;
    }
  }

  next.push(op);
  return next;
}

export function pendingFor(queue: readonly Op[], recipeId: string): Op[] {
  return queue.filter((o) => (o.type === "createRecipe" || o.type === "patchRecipe" ? o.id : o.recipeId) === recipeId);
}

/** The HTTP request an operation becomes. */
export function toRequest(op: Op): { method: string; path: string; body?: unknown } {
  switch (op.type) {
    case "createRecipe":
      return { method: "POST", path: "/api/recipes", body: { id: op.id, ...op.body } };
    case "patchRecipe":
      return { method: "PATCH", path: `/api/recipes/${op.id}`, body: op.body };
    case "createRow":
      return { method: "POST", path: `/api/recipes/${op.recipeId}/${op.kind}s`, body: { id: op.id, ...op.body } };
    case "patchRow":
      return { method: "PATCH", path: `/api/${op.kind}s/${op.id}`, body: op.body };
    case "deleteRow":
      return { method: "DELETE", path: `/api/${op.kind}s/${op.id}` };
  }
}

function sortByPosition<T extends { position: number }>(rows: T[]): T[] {
  return rows.sort((a, b) => a.position - b.position);
}

/**
 * Lays edits that have not reached the server yet over a recipe fetched from
 * the server, so reopening a recipe offline (or before the queue drains)
 * never shows older text than she typed.
 */
export function applyPending(recipe: Recipe, queue: readonly Op[]): Recipe {
  let ingredients = [...recipe.ingredients];
  let steps = [...recipe.steps];
  let head: Recipe = { ...recipe };
  for (const op of pendingFor(queue, recipe.id)) {
    if (op.type === "createRecipe" || op.type === "patchRecipe") {
      head = { ...head, ...(op.body as Partial<Recipe>) };
      continue;
    }
    if (op.kind === "ingredient") {
      ingredients = applyRowOp(ingredients, op, { amount: "", name: "", note: "" }) as Ingredient[];
    } else {
      steps = applyRowOp(steps, op, { text: "" }) as Step[];
    }
  }
  return { ...head, ingredients: sortByPosition(ingredients), steps: sortByPosition(steps) };
}

function applyRowOp<T extends { id: string; position: number }>(
  rows: T[],
  op: Extract<Op, { type: "createRow" | "patchRow" | "deleteRow" }>,
  blank: Record<string, unknown>,
): T[] {
  if (op.type === "deleteRow") return rows.filter((r) => r.id !== op.id);
  const index = rows.findIndex((r) => r.id === op.id);
  if (index === -1) {
    if (op.type !== "createRow") return rows;
    return [...rows, { ...blank, position: Number.MAX_SAFE_INTEGER, ...op.body, id: op.id } as unknown as T];
  }
  const copy = [...rows];
  copy[index] = { ...(copy[index] as T), ...op.body };
  return copy;
}

/** Retry delay for the n-th consecutive failure: 1 s, 2 s, 4 s ... capped at 30 s. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));
}
