import { describe, expect, it } from "vitest";

/** Fails the test when a value that must exist is missing. */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}
import { hasText, insertRow, moveRow, removeRow, rowText, updateRow, withStarterRow } from "../../../src/app/editorOps";
import type { Recipe } from "../../../src/shared/types";
import { LIMITS } from "../../../src/shared/validation";

let counter = 0;
const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

function recipe(): Recipe {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Cơm tấm",
    note: "",
    status: "draft",
    last_step: 2,
    created_at: 1,
    updated_at: 1,
    updated_by: "",
    ingredients: [],
    steps: [],
  };
}

describe("editor operations (UX-5, UX-6, UX-7)", () => {
  it("adds a starter row on steps 2 and 3 only when the list is empty", () => {
    const r = recipe();
    expect(withStarterRow(r, 1, newId)).toBeNull();
    const two = withStarterRow(r, 2, newId);
    expect(two?.recipe.ingredients).toHaveLength(1);
    expect(two?.ops[0]?.type).toBe("createRow");
    expect(withStarterRow(must(two).recipe, 2, newId)).toBeNull();
    expect(withStarterRow(r, 3, newId)?.recipe.steps).toHaveLength(1);
  });

  it("inserts below the current row (Enter) and keeps order", () => {
    let r = recipe();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const id = newId();
      ids.push(id);
      r = must(insertRow(r, "step", i, id)).recipe;
    }
    const middle = newId();
    r = must(insertRow(r, "step", 1, middle)).recipe;
    expect(r.steps.map((s) => s.id)).toEqual([ids[0], middle, ids[1], ids[2]]);
  });

  it("refuses more rows than the limit", () => {
    let r = recipe();
    for (let i = 0; i < LIMITS.rowsPerList; i++) r = must(insertRow(r, "ingredient", i, newId())).recipe;
    expect(insertRow(r, "ingredient", 0, newId())).toBeNull();
  });

  it("edits, moves and removes rows with matching save operations", () => {
    let r = recipe();
    const a = newId();
    const b = newId();
    r = must(insertRow(r, "ingredient", 0, a)).recipe;
    r = must(insertRow(r, "ingredient", 1, b)).recipe;

    const edited = updateRow(r, "ingredient", a, "name", "tấm");
    expect(edited.recipe.ingredients[0]?.name).toBe("tấm");
    expect(edited.ops).toEqual([{ type: "patchRow", kind: "ingredient", id: a, recipeId: r.id, body: { name: "tấm" } }]);

    const moved = moveRow(edited.recipe, "ingredient", 0, 1);
    expect(moved.recipe.ingredients.map((i) => i.id)).toEqual([b, a]);
    expect(moved.ops).toHaveLength(1);

    const removed = removeRow(moved.recipe, "ingredient", a);
    expect(removed.recipe.ingredients.map((i) => i.id)).toEqual([b]);
    expect(removed.index).toBe(1);
    expect(removed.removed && hasText(removed.removed)).toBe(true);
    expect(rowText(must(removed.removed))).toEqual({ amount: "", name: "tấm", note: "" });
  });
});
