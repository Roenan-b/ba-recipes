export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Household passphrase, set with `wrangler secret put PASSPHRASE` (SEC-1, SEC-12). */
  PASSPHRASE?: string;
}
