/**
 * Turns a "Save a copy of all recipes" data file (JSON) into SQL that loads
 * it into a D1 database for one person (README: Restore, and test T-8).
 *
 *   npm run restore:sql -- ba-recipes-2026-12-01.json --person 2 > restore.sql
 *   npx wrangler d1 execute ba-recipes --local --file restore.sql
 *
 * --person is the person's number from the People screen (the owner is 1,
 * which is the default).
 *
 * It uses the same code the integration test uses, loaded through Vite so the
 * TypeScript source runs as is.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const args = process.argv.slice(2);
let path;
let person = 1;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--person") person = Number(args[++i]);
  else path = args[i];
}
if (!path || !Number.isSafeInteger(person) || person < 1) {
  console.error("Usage: npm run restore:sql -- <export.json> [--person <number>] > restore.sql");
  process.exit(1);
}

const source = fileURLToPath(new URL("../src/shared/exportSql.ts", import.meta.url));
const { module } = await runnerImport(source, { configFile: false, logLevel: "silent" });
const file = module.parseExportFile(JSON.parse(readFileSync(path, "utf8")));
process.stdout.write(`${module.exportToSql(file, person).join("\n")}\n`);
console.error(`${file.recipes.length} recipes written as SQL for person ${person}.`);
