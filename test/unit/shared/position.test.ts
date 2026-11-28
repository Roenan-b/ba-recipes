import { describe, expect, it } from "vitest";
import { REBALANCE_GAP, applyPositions, between, planInsert, planMove, rebalance } from "../../../src/shared/position";

const rows = (...positions: number[]) => positions.map((position, i) => ({ id: String.fromCharCode(97 + i), position }));
const order = (list: { id: string }[]) => list.map((r) => r.id).join("");

describe("between", () => {
  it("handles empty, start, end and middle", () => {
    expect(between(undefined, undefined)).toBe(1);
    expect(between(undefined, 1)).toBe(0);
    expect(between(3, undefined)).toBe(4);
    expect(between(1, 2)).toBe(1.5);
  });
});

describe("planInsert", () => {
  it("puts a new row at the requested index with no other changes", () => {
    const list = rows(1, 2, 3);
    for (let index = 0; index <= 3; index++) {
      const plan = planInsert(list, index);
      expect(plan.updates).toEqual([]);
      const result = applyPositions([...list, { id: "x", position: plan.position }], []);
      expect(result.findIndex((r) => r.id === "x")).toBe(index);
    }
  });

  it("renumbers when the neighbours are too close", () => {
    const list = rows(1, 1 + REBALANCE_GAP / 2, 3);
    const plan = planInsert(list, 1);
    expect(plan.updates.length).toBeGreaterThan(0);
    const moved = applyPositions(list, plan.updates);
    const result = applyPositions([...moved, { id: "x", position: plan.position }], []);
    expect(order(result)).toBe("axbc");
  });

  it("survives many inserts in the same spot", () => {
    let list = rows(1, 2);
    for (let i = 0; i < 80; i++) {
      const plan = planInsert(list, 1);
      list = applyPositions([...applyPositions(list, plan.updates), { id: `n${i}`, position: plan.position }], []);
    }
    expect(list[0]?.id).toBe("a");
    expect(list[1]?.id).toBe("n79");
    expect(list[list.length - 1]?.id).toBe("b");
    expect(new Set(list.map((r) => r.position)).size).toBe(list.length);
  });
});

describe("planMove", () => {
  it("moves a row to every final index with one update", () => {
    const list = rows(1, 2, 3, 4);
    expect(order(applyPositions(list, planMove(list, 0, 3)))).toBe("bcda");
    expect(order(applyPositions(list, planMove(list, 3, 0)))).toBe("dabc");
    expect(order(applyPositions(list, planMove(list, 1, 2)))).toBe("acbd");
    expect(order(applyPositions(list, planMove(list, 2, 1)))).toBe("acbd");
    expect(planMove(list, 1, 2)).toHaveLength(1);
  });

  it("ignores no-op and out-of-range moves", () => {
    const list = rows(1, 2, 3);
    expect(planMove(list, 1, 1)).toEqual([]);
    expect(planMove(list, 5, 0)).toEqual([]);
  });

  it("renumbers when the gap is too small", () => {
    const list = rows(1, 1 + REBALANCE_GAP / 4, 3);
    const updates = planMove(list, 2, 1);
    expect(order(applyPositions(list, updates))).toBe("acb");
  });
});

describe("rebalance", () => {
  it("returns only rows whose position changes", () => {
    expect(rebalance(rows(1, 2, 7))).toEqual([{ id: "c", position: 3 }]);
  });
});
