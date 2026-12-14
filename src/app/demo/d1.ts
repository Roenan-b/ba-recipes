import type { Database, SqlValue } from "sql.js";

/**
 * Demo build only. A stand-in for Cloudflare D1 that runs the same SQL in
 * the browser with sql.js (SQLite compiled to WebAssembly), so the demo uses
 * the real Worker code and the real migrations. It covers the parts of the
 * D1 API the Worker uses: prepare, bind, first, all, run, raw and batch.
 */

interface Meta {
  changes: number;
  last_row_id: number;
}

export interface DemoResult<T = Record<string, unknown>> {
  success: true;
  results: T[];
  meta: Meta;
}

type Bindable = SqlValue | boolean | undefined;

/** sql.js errors carry no D1 prefix; the Worker spots database errors by it. */
function asD1Error(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  return new Error(`D1_ERROR: ${message}: SQLITE_ERROR`);
}

export class DemoStatement {
  constructor(
    private readonly db: DemoD1,
    readonly sql: string,
    readonly params: SqlValue[] = [],
  ) {}

  bind(...values: Bindable[]): DemoStatement {
    const params = values.map((v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v));
    return new DemoStatement(this.db, this.sql, params);
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.db.execute(this.sql, this.params).results[0];
    if (!row) return null;
    return (column === undefined ? row : row[column]) as T;
  }

  async all<T = Record<string, unknown>>(): Promise<DemoResult<T>> {
    return this.db.execute(this.sql, this.params) as DemoResult<T>;
  }

  async run<T = Record<string, unknown>>(): Promise<DemoResult<T>> {
    return this.db.execute(this.sql, this.params) as DemoResult<T>;
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    return this.db.execute(this.sql, this.params).results.map((row) => Object.values(row)) as T[];
  }
}

export class DemoD1 {
  /** Called after any statement that changed data, so the demo can save it. */
  onChange: () => void = () => undefined;

  constructor(readonly sqlite: Database) {}

  prepare(sql: string): DemoStatement {
    return new DemoStatement(this, sql);
  }

  /** Like D1, a batch runs as one transaction: all of it or none of it. */
  async batch(statements: DemoStatement[]): Promise<DemoResult[]> {
    this.sqlite.run("BEGIN");
    try {
      const results = statements.map((s) => this.execute(s.sql, s.params, false));
      this.sqlite.run("COMMIT");
      this.notifyIfChanged(results);
      return results;
    } catch (err) {
      this.sqlite.run("ROLLBACK");
      throw err;
    }
  }

  async exec(sql: string): Promise<{ count: number }> {
    try {
      this.sqlite.exec(sql);
    } catch (err) {
      throw asD1Error(err);
    }
    this.onChange();
    return { count: 1 };
  }

  execute(sql: string, params: SqlValue[], notify = true): DemoResult {
    const before = this.totalChanges();
    const results: Record<string, unknown>[] = [];
    try {
      const stmt = this.sqlite.prepare(sql);
      try {
        stmt.bind(params);
        while (stmt.step()) results.push(stmt.getAsObject());
      } finally {
        stmt.free();
      }
    } catch (err) {
      throw asD1Error(err);
    }
    // D1 reports the rows the statement itself changed, not those its
    // triggers changed; sqlite3_changes() is that number, but it keeps the
    // last write's count after a read, so only use it when something changed.
    const changes = this.totalChanges() > before ? this.sqlite.getRowsModified() : 0;
    const lastId = Number(this.sqlite.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] ?? 0);
    const result: DemoResult = { success: true, results, meta: { changes, last_row_id: lastId } };
    if (notify) this.notifyIfChanged([result]);
    return result;
  }

  private notifyIfChanged(results: DemoResult[]): void {
    if (results.some((r) => r.meta.changes > 0)) this.onChange();
  }

  private totalChanges(): number {
    return Number(this.sqlite.exec("SELECT total_changes()")[0]?.values[0]?.[0] ?? 0);
  }
}
