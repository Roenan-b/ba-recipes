/**
 * The printable copy of every recipe (FR-10). Kept as plain functions so the
 * escaping is unit-tested and the same markup serves the on-screen print page
 * and the downloadable HTML file.
 */
import { APP_TITLE, DEDICATION } from "../shared/config";
import type { ExportFile, ExportedRecipe } from "../shared/types";

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const collator = new Intl.Collator("vi", { sensitivity: "base" });

/** Finished recipes first in alphabetical order, then drafts. */
export function printableRecipes(file: ExportFile): ExportedRecipe[] {
  const byName = (a: ExportedRecipe, b: ExportedRecipe) => collator.compare(a.name, b.name);
  return [
    ...file.recipes.filter((r) => r.status === "finished").sort(byName),
    ...file.recipes.filter((r) => r.status === "draft").sort(byName),
  ];
}

function recipeHtml(recipe: ExportedRecipe): string {
  const draft = recipe.status === "draft" ? ' <span class="draft">(not finished yet)</span>' : "";
  const note = recipe.note ? `<p class="note">${escapeHtml(recipe.note)}</p>` : "";
  const ingredients = recipe.ingredients
    .filter((i) => i.amount || i.name || i.note)
    .map((i) => {
      const amount = i.amount ? `<strong>${escapeHtml(i.amount)}</strong> ` : "";
      const extra = i.note ? ` <em>(${escapeHtml(i.note)})</em>` : "";
      return `<li>${amount}${escapeHtml(i.name)}${extra}</li>`;
    })
    .join("");
  const steps = recipe.steps
    .filter((s) => s.text.trim())
    .map((s) => `<li>${escapeHtml(s.text).replace(/\n/g, "<br>")}</li>`)
    .join("");
  return [
    `<article class="recipe">`,
    `<h2>${escapeHtml(recipe.name || "Untitled")}${draft}</h2>`,
    note,
    ingredients ? `<h3>Ingredients</h3><ul>${ingredients}</ul>` : "",
    steps ? `<h3>Steps</h3><ol>${steps}</ol>` : "",
    `</article>`,
  ].join("");
}

/** A complete, self-contained HTML document with no scripts or external files. */
export function printableDocument(file: ExportFile): string {
  const date = file.exported_at.slice(0, 10);
  const body = printableRecipes(file).map(recipeHtml).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(APP_TITLE)} (${date})</title>
<style>
body { font: 18px/1.5 Georgia, "Times New Roman", serif; color: #2b211b; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
h1 { font-size: 2rem; margin-bottom: 0; }
.dedication { font-style: italic; margin-top: 0.25rem; }
.recipe { break-inside: avoid-page; border-top: 1px solid #c9b8a6; padding-top: 1rem; margin-top: 1.5rem; }
h2 { font-size: 1.5rem; margin: 0 0 0.25rem; }
h3 { font-size: 1.1rem; margin: 1rem 0 0.25rem; }
.note { font-style: italic; margin: 0; }
.draft { font-size: 1rem; font-weight: normal; }
li { margin-bottom: 0.35rem; }
@media print { body { margin: 0; } .recipe { break-before: page; border: 0; } .recipe:first-of-type { break-before: auto; } }
</style>
</head>
<body>
<h1>${escapeHtml(APP_TITLE)}</h1>
<p class="dedication">${escapeHtml(DEDICATION)}</p>
<p>Saved on ${date}. ${file.recipes.length} ${file.recipes.length === 1 ? "recipe" : "recipes"}.</p>
${body}
</body>
</html>
`;
}

export function downloadFile(filename: string, contents: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([contents as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
