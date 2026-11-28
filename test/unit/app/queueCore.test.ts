import { describe, expect, it } from "vitest";
import { type Op, applyPending, backoffMs, enqueue, toRequest } from "../../../src/app/queueCore";
import type { Recipe } from "../../../src/shared/types";

const R = "11111111-1111-4111-8111-111111111111";
const ROW = "22222222-2222-4222-8222-222222222222";

function build(...ops: Op[]): Op[] {
  return ops.reduce<Op[]>((queue, op) => enqueue(queue, op), []);
}

describe("save queue coalescing (FR-5, SRS 5.2)", () => {
  it("turns a burst of keystrokes into one create", () => {
    const queue = build(
      { type: "createRecipe", id: R, body: { name: "P" } },
      { type: "patchRecipe", id: R, body: { name: "Ph" } },
      { type: "patchRecipe", id: R, body: { name: "Phở" } },
    );
    expect(queue).toEqual([{ type: "createRecipe", id: R, body: { name: "Phở" } }]);
  });

  it("keeps last_step out of the create body", () => {
    const queue = build({ type: "createRecipe", id: R, body: { name: "Phở" } }, { type: "patchRecipe", id: R, body: { last_step: 2 } });
    expect(queue).toHaveLength(2);
  });

  it("merges row edits into one patch with only the changed fields", () => {
    const queue = build(
      { type: "patchRow", kind: "ingredient", id: ROW, recipeId: R, body: { amount: "1" } },
      { type: "patchRow", kind: "ingredient", id: ROW, recipeId: R, body: { name: "salt" } },
    );
    expect(queue).toEqual([{ type: "patchRow", kind: "ingredient", id: ROW, recipeId: R, body: { amount: "1", name: "salt" } }]);
  });

  it("sends nothing for a row created and removed before it was sent", () => {
    const queue = build(
      { type: "createRow", kind: "step", id: ROW, recipeId: R, body: { position: 1, text: "" } },
      { type: "patchRow", kind: "step", id: ROW, recipeId: R, body: { text: "Boil" } },
      { type: "deleteRow", kind: "step", id: ROW, recipeId: R },
    );
    expect(queue).toEqual([]);
  });

  it("keeps a delete for a row the server already has", () => {
    const queue = build(
      { type: "patchRow", kind: "step", id: ROW, recipeId: R, body: { text: "Boil" } },
      { type: "deleteRow", kind: "step", id: ROW, recipeId: R },
    );
    expect(queue).toEqual([{ type: "deleteRow", kind: "step", id: ROW, recipeId: R }]);
  });

  it("maps operations to API requests", () => {
    expect(toRequest({ type: "createRow", kind: "ingredient", id: ROW, recipeId: R, body: { position: 1 } })).toEqual({
      method: "POST",
      path: `/api/recipes/${R}/ingredients`,
      body: { id: ROW, position: 1 },
    });
    expect(toRequest({ type: "deleteRow", kind: "step", id: ROW, recipeId: R })).toEqual({ method: "DELETE", path: `/api/steps/${ROW}` });
  });

  it("backs off up to 30 seconds", () => {
    expect(backoffMs(0)).toBe(1000);
    expect(backoffMs(3)).toBe(8000);
    expect(backoffMs(20)).toBe(30_000);
  });
});

describe("applyPending", () => {
  it("shows unsent edits over the server copy", () => {
    const server: Recipe = {
      id: R,
      name: "Pho",
      note: "",
      status: "draft",
      last_step: 2,
      created_at: 1,
      updated_at: 1,
      updated_by: "",
      ingredients: [{ id: ROW, position: 1, amount: "", name: "beef", note: "" }],
      steps: [],
    };
    const result = applyPending(
      server,
      build(
        { type: "patchRecipe", id: R, body: { name: "Phở bò" } },
        { type: "patchRow", kind: "ingredient", id: ROW, recipeId: R, body: { amount: "500 g" } },
        { type: "createRow", kind: "step", id: "33333333-3333-4333-8333-333333333333", recipeId: R, body: { position: 1, text: "Char the onions" } },
      ),
    );
    expect(result.name).toBe("Phở bò");
    expect(result.ingredients[0]?.amount).toBe("500 g");
    expect(result.steps.map((s) => s.text)).toEqual(["Char the onions"]);
  });
});
