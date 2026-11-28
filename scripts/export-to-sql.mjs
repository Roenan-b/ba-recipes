/**
 * Turns a "Save a copy of all recipes" data file (JSON) into SQL that loads
 * it into an empty D1 database (README: Restore, and test T-8).
 *
 *   npm run restore:sql -- ba-recipes-2026-12-01.json > restore.sql
 *   npx wrangler d1 execute ba-recipes --local --file restore.sql
 *
 * It uses the same code the integration test uses, loaded through Vite so the
 * TypeScript source runs as is.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const path = process.argv[2];
if (!path) {
  console.error("Usage: npm run restore:sql -- <export.json> > restore.sql");
  process.exit(1);
}

const source = fileURLToPath(new URL("../src/shared/exportSql.ts", import.meta.url));
const { module } = await runnerImport(source, { configFile: false, logLevel: "silent" });
const file = module.parseExportFile(JSON.parse(readFileSync(path, "utf8")));
process.stdout.write(`${module.exportToSql(file).join("\n")}\n`);
console.error(`${file.recipes.length} recipes written as SQL.`);
