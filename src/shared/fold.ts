/**
 * Accent-insensitive folding for search (FR-7, SRS 5.3).
 *
 * SQLite has no accent-folding collation, so the Worker stores a folded copy
 * of the dish name and ingredient names in recipes.search_text and folds the
 * query the same way before running LIKE.
 *
 * Steps: Unicode NFD, strip combining marks, map đ/Đ to d (đ is a separate
 * letter, not a d with a combining mark, so NFD leaves it alone), lowercase,
 * collapse runs of whitespace.
 */
export function fold(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Builds recipes.search_text from the dish name and its ingredient names.
 * Parts are joined with a newline so a query never matches across the
 * boundary between two different ingredients.
 */
export function buildSearchText(name: string, ingredientNames: readonly string[]): string {
  return [name, ...ingredientNames]
    .map(fold)
    .filter((part) => part.length > 0)
    .join("\n");
}

/** Escapes LIKE wildcards so a typed % or _ matches literally (used with ESCAPE '\'). */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
