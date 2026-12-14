import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { type BookFonts, PAGE_HEIGHT, PAGE_WIDTH, buildBookPdf } from "../../../src/app/book/bookPdf";
import type { ExportedRecipe } from "../../../src/shared/types";

const dir = path.join(import.meta.dirname, "../../../src/app/book/fonts");
const fonts: BookFonts = {
  regular: readFileSync(path.join(dir, "Lora-Regular.ttf")),
  italic: readFileSync(path.join(dir, "Lora-Italic.ttf")),
  semibold: readFileSync(path.join(dir, "Lora-SemiBold.ttf")),
  bold: readFileSync(path.join(dir, "Lora-Bold.ttf")),
};

let n = 0;
function recipe(name: string, steps: string[], extra: Partial<ExportedRecipe> = {}): ExportedRecipe {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name,
    note: "",
    status: "finished",
    last_step: 3,
    created_at: 1,
    updated_at: 1,
    ingredients: [{ id: `i${n}`, position: 1, amount: "2 cups", name: "rice", note: "rinsed" }],
    steps: steps.map((text, i) => ({ id: `s${n}-${i}`, position: i + 1, text })),
    ...extra,
  };
}

const printedOn = new Date("2026-12-20T12:00:00Z");

describe("printed book PDF", () => {
  it("lays out a title page, contents and one recipe per page on US Letter, with an even page count", async () => {
    const recipes = [
      recipe("Bún bò Huế", ["Simmer the bones for 3 hours.", "Add lemongrass and mắm ruốc."]),
      recipe("Cá kho tộ", ["Caramelize the sugar.", "Add the fish and nước mắm."], { note: "Ba's favourite for Tết 🎉" }),
      recipe("Phở", ["Char the onion and ginger."]),
    ];
    const result = await buildBookPdf({ title: "Ba's Recipes", subtitle: "For the dishes Ba taught us", author: "Madison", recipes, printedOn }, fonts);
    // Title, back of title, contents, then three one-page recipes: six pages, already even.
    expect(result.contents).toEqual([
      { name: "Bún bò Huế", page: 4 },
      { name: "Cá kho tộ", page: 5 },
      { name: "Phở", page: 6 },
    ]);
    expect(result.pageCount).toBe(6);

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(6);
    for (const page of doc.getPages()) expect(page.getSize()).toEqual({ width: PAGE_WIDTH, height: PAGE_HEIGHT });
    expect(doc.getTitle()).toBe("Ba's Recipes");
    expect(doc.getAuthor()).toBe("Madison");
  });

  it("continues a long recipe on the next page and keeps the count even", async () => {
    const long = recipe(
      "Bánh chưng",
      Array.from({ length: 60 }, (_, i) => `Step ${i + 1}: wrap the rice, mung beans and pork belly in dong leaves, then tie it firmly with string so it holds its shape while it boils.`),
    );
    const short = recipe("Chè ba màu", ["Layer the beans and jelly, then pour coconut milk over the top."]);
    const result = await buildBookPdf({ title: "Ba's Recipes", subtitle: "", author: "Roe", recipes: [long, short], printedOn }, fonts);
    const [first, second] = result.contents;
    expect(first?.page).toBe(4);
    expect((second?.page ?? 0) - (first?.page ?? 0)).toBeGreaterThan(1);
    expect(result.pageCount % 2).toBe(0);
  });

  it("gives the contents more pages when there are many recipes, and numbers stay in order", async () => {
    const recipes = Array.from({ length: 70 }, (_, i) => recipe(`Recipe number ${i + 1}`, ["Cook it."]));
    const result = await buildBookPdf({ title: "Many", subtitle: "", author: "Roe", recipes, printedOn }, fonts);
    const pages = result.contents.map((c) => c.page);
    expect(pages[0]).toBeGreaterThan(4);
    for (let i = 1; i < pages.length; i++) expect(pages[i]).toBe((pages[i - 1] as number) + 1);
    expect(result.pageCount % 2).toBe(0);
  });

  it("refuses an empty book", async () => {
    await expect(buildBookPdf({ title: "x", subtitle: "", author: "Roe", recipes: [], printedOn }, fonts)).rejects.toThrow();
  });
});
