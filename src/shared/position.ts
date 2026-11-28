/**
 * Ordering math for ingredient and step rows (FR-3, FR-4, SRS 5.3).
 *
 * Rows carry a REAL `position`. Inserting or moving a row writes only that
 * row, at the midpoint of its new neighbours. When two neighbours get closer
 * than REBALANCE_GAP, the whole list is renumbered 1..n once.
 */
export const REBALANCE_GAP = 1e-6;

export interface Positioned {
  id: string;
  position: number;
}

export interface PositionUpdate {
  id: string;
  position: number;
}

/** Position strictly between `before` and `after`; either side may be missing. */
export function between(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return 1;
  if (before === undefined) return (after as number) - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

function sorted<T extends Positioned>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.position - b.position);
}

function tooClose(before: number | undefined, after: number | undefined): boolean {
  return before !== undefined && after !== undefined && after - before < REBALANCE_GAP;
}

/** Renumbers rows 1..n in their current order. Returns only rows that change. */
export function rebalance<T extends Positioned>(rows: readonly T[]): PositionUpdate[] {
  return sorted(rows).flatMap((row, index) =>
    row.position === index + 1 ? [] : [{ id: row.id, position: index + 1 }],
  );
}

export interface InsertPlan {
  /** Position for the new row. */
  position: number;
  /** Existing rows that must be renumbered first (usually empty). */
  updates: PositionUpdate[];
}

/**
 * Plans inserting a new row so it lands at `index` in the ordered list
 * (0 = first, rows.length = last).
 */
export function planInsert<T extends Positioned>(rows: readonly T[], index: number): InsertPlan {
  let ordered = sorted(rows);
  const at = Math.max(0, Math.min(index, ordered.length));
  let updates: PositionUpdate[] = [];
  if (tooClose(ordered[at - 1]?.position, ordered[at]?.position)) {
    updates = rebalance(ordered);
    ordered = ordered.map((row, i) => ({ ...row, position: i + 1 }));
  }
  return { position: between(ordered[at - 1]?.position, ordered[at]?.position), updates };
}

/**
 * Plans moving the row at `from` so it ends at index `to` in the final order.
 * Normally returns a single update for the moved row.
 */
export function planMove<T extends Positioned>(
  rows: readonly T[],
  from: number,
  to: number,
): PositionUpdate[] {
  const ordered = sorted(rows);
  if (from < 0 || from >= ordered.length) return [];
  const target = Math.max(0, Math.min(to, ordered.length - 1));
  if (target === from) return [];
  const moving = ordered[from] as T;
  const rest = ordered.filter((_, i) => i !== from);
  const before = rest[target - 1]?.position;
  const after = rest[target]?.position;
  if (!tooClose(before, after)) {
    return [{ id: moving.id, position: between(before, after) }];
  }
  // Neighbours too close: renumber the final order 1..n.
  const finalOrder = [...rest.slice(0, target), moving, ...rest.slice(target)];
  return finalOrder
    .map((row, i) => ({ id: row.id, position: i + 1 }))
    .filter((update) => ordered.find((r) => r.id === update.id)?.position !== update.position);
}

/** Applies position updates to a list and returns it in order. */
export function applyPositions<T extends Positioned>(
  rows: readonly T[],
  updates: readonly PositionUpdate[],
): T[] {
  const byId = new Map(updates.map((u) => [u.id, u.position]));
  return sorted(rows.map((row) => (byId.has(row.id) ? { ...row, position: byId.get(row.id) as number } : row)));
}
