/**
 * App-wide text that Roe may want to change before the gift is handed over.
 *
 * SRS open question Q1 asks whether the title should read "Ba" or "Bà".
 * The SRS spelling is used until that is confirmed; change APP_TITLE here and
 * in public/manifest.webmanifest and index.html (the <title> and the
 * apple-mobile-web-app-title meta tag), which cannot import this file.
 */
export const APP_TITLE = "Ba's Recipes";

/** Dedication line on the home screen (UX-11). */
export const DEDICATION = "For the dishes Ba taught you, so they are never lost.";

/** One-line welcome shown while the recipe book is still empty (UX-9). */
export const WELCOME_LINE = "Ba's recipes, kept safe. Tap Add a recipe to start.";

/** Days a deleted recipe stays in Recently deleted (FR-9). */
export const DELETED_RETENTION_DAYS = 30;
