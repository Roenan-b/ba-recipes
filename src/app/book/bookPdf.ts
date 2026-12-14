/**
 * Builds the printed recipe book as a PDF, in the browser, so the Worker
 * spends no CPU time on it (Cloudflare's free plan allows 10 ms per request).
 *
 * Trim size: US Letter, 8.5 x 11 in (612 x 792 pt), portrait, no bleed.
 * Margins mirror for binding: 1 in on the inside (spine) edge, 0.75 in on
 * the outside and top, 1 in at the bottom. Text is black and grey only
 * (DeviceGray), and all four Lora font files are embedded whole.
 *
 * Page order:
 *   1  title page
 *   2  back of the title page (blank but for the print date)
 *   3+ contents, with dot leaders and page numbers
 *   then one recipe per page, starting on a new page; a recipe that runs
 *   over carries "(continued)" at the top of the next page
 *   a blank page at the end if needed, so the count is even
 * Page numbers sit in the outside bottom corner from page 3 on.
 *
 * Kept free of DOM code so unit tests can run it in Node with the font files.
 */
import fontkit from "@pdf-lib/fontkit";
import { type Color, PDFDocument, type PDFFont, type PDFPage, grayscale } from "pdf-lib";
import type { ExportedRecipe } from "../../shared/types";

export interface BookFonts {
  regular: Uint8Array;
  italic: Uint8Array;
  semibold: Uint8Array;
  bold: Uint8Array;
}

export interface BookOptions {
  title: string;
  subtitle: string;
  /** Whose recipes these are; goes into the PDF's properties. */
  author: string;
  /** Recipes in the order they appear: finished first, then drafts if wanted. */
  recipes: ExportedRecipe[];
  printedOn: Date;
}

export interface BookResult {
  bytes: Uint8Array;
  pageCount: number;
  /** Where each recipe starts, as printed in the contents. */
  contents: { name: string; page: number }[];
}

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;
export const MARGIN = { inside: 72, outside: 54, top: 54, bottom: 72 };
const TEXT_WIDTH = PAGE_WIDTH - MARGIN.inside - MARGIN.outside;
const FOOTER_Y = 36;

type FontKey = "regular" | "italic" | "semibold" | "bold";
const INK = grayscale(0);
const SOFT = grayscale(0.3);
const RULE = grayscale(0.55);

interface Run {
  text: string;
  font: FontKey;
}

interface Piece extends Run {
  width: number;
  space: boolean;
}

type Line = { pieces: Piece[]; width: number };

class Fonts {
  private allowed: Record<FontKey, Set<number>>;

  constructor(public readonly f: Record<FontKey, PDFFont>) {
    this.allowed = {
      regular: new Set(f.regular.getCharacterSet()),
      italic: new Set(f.italic.getCharacterSet()),
      semibold: new Set(f.semibold.getCharacterSet()),
      bold: new Set(f.bold.getCharacterSet()),
    };
  }

  /**
   * NFC-normalizes (so Vietnamese tone marks use the font's ready-made
   * letters) and drops characters the font has no shape for, such as emoji,
   * which would otherwise print as empty boxes.
   */
  clean(text: string, font: FontKey): string {
    const allowed = this.allowed[font];
    let out = "";
    for (const ch of text.normalize("NFC").replace(/[\t\u00a0\u2007\u202f]/g, " ")) {
      if (ch === "\n" || allowed.has(ch.codePointAt(0) as number)) out += ch;
    }
    return out;
  }

  width(text: string, font: FontKey, size: number): number {
    return this.f[font].widthOfTextAtSize(text, size);
  }
}

/** Greedy word wrap over runs of mixed fonts. "\n" forces a new line. */
function wrap(fonts: Fonts, runs: Run[], size: number, maxWidth: number): Line[] {
  const lines: Line[] = [];
  let current: Piece[] = [];
  let width = 0;

  const finish = () => {
    while (current.length > 0 && (current[current.length - 1] as Piece).space) current.pop();
    lines.push({ pieces: current, width: current.reduce((sum, p) => sum + p.width, 0) });
    current = [];
    width = 0;
  };

  const place = (text: string, font: FontKey) => {
    const space = /^\s+$/.test(text);
    if (space) {
      if (current.length === 0) return;
      const w = fonts.width(" ", font, size);
      current.push({ text: " ", font, width: w, space: true });
      width += w;
      return;
    }
    let w = fonts.width(text, font, size);
    if (width + w > maxWidth && current.length > 0) finish();
    // A single word wider than the line (a long web address) breaks anywhere.
    let rest = text;
    while (w > maxWidth) {
      let cut = rest.length - 1;
      while (cut > 1 && fonts.width(rest.slice(0, cut), font, size) > maxWidth - width) cut -= 1;
      const head = rest.slice(0, cut);
      current.push({ text: head, font, width: fonts.width(head, font, size), space: false });
      finish();
      rest = rest.slice(cut);
      w = fonts.width(rest, font, size);
    }
    current.push({ text: rest, font, width: w, space: false });
    width += w;
  };

  for (const run of runs) {
    const text = fonts.clean(run.text, run.font);
    const parts = text.split("\n");
    parts.forEach((part, i) => {
      if (i > 0) finish();
      for (const token of part.split(/(\s+)/)) if (token) place(token, run.font);
    });
  }
  if (current.length > 0 || lines.length === 0) finish();
  return lines;
}

interface PageInfo {
  page: PDFPage;
  number: number;
  /** Pages left empty on purpose get no page number. */
  blank: boolean;
}

class Book {
  readonly pages: PageInfo[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly fonts: Fonts,
  ) {}

  addPage(blank = false): PageInfo {
    const page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    const info = { page, number: this.pages.length + 1, blank };
    this.pages.push(info);
    return info;
  }

  /** Left edge of the text block: the inside margin is on the left of right-hand (odd) pages. */
  static left(pageNumber: number): number {
    return pageNumber % 2 === 1 ? MARGIN.inside : MARGIN.outside;
  }

  drawLine(info: PageInfo, line: Line, x: number, y: number, size: number, color: Color = INK): void {
    let cursor = x;
    for (const piece of line.pieces) {
      if (!piece.space) {
        info.page.drawText(piece.text, { x: cursor, y, size, font: this.fonts.f[piece.font], color });
      }
      cursor += piece.width;
    }
  }

  centered(info: PageInfo, runs: Run[], size: number, leading: number, y: number, color: Color = INK): number {
    const lines = wrap(this.fonts, runs, size, TEXT_WIDTH);
    for (const line of lines) {
      this.drawLine(info, line, (PAGE_WIDTH - line.width) / 2, y, size, color);
      y -= leading;
    }
    return y;
  }
}

/** Keeps writing down the page and starts a continuation page when it fills. */
class Flow {
  info: PageInfo;
  y: number;

  constructor(
    private readonly book: Book,
    private readonly continuedTitle: string,
  ) {
    this.info = book.addPage();
    this.y = PAGE_HEIGHT - MARGIN.top;
  }

  get left(): number {
    return Book.left(this.info.number);
  }

  /** Makes sure `height` points fit above the bottom margin, else turns the page. */
  need(height: number): void {
    if (this.y - height >= MARGIN.bottom) return;
    this.info = this.book.addPage();
    this.y = PAGE_HEIGHT - MARGIN.top;
    const header = wrap(this.book.fonts, [{ text: `${this.continuedTitle} (continued)`, font: "italic" }], 10, TEXT_WIDTH)[0] as Line;
    this.book.drawLine(this.info, header, this.left, this.y - 10, 10, SOFT);
    this.y -= 30;
  }

  /** Writes wrapped text. `hang` indents every line, for list items. */
  paragraph(runs: Run[], size: number, leading: number, options: { hang?: number; marker?: Run; color?: Color; keepLines?: number } = {}): void {
    const hang = options.hang ?? 0;
    const lines = wrap(this.book.fonts, runs, size, TEXT_WIDTH - hang);
    // Avoid leaving a lone first line at the foot of a page.
    this.need(leading * Math.min(lines.length, options.keepLines ?? 2));
    lines.forEach((line, i) => {
      this.need(leading);
      const baseline = this.y - size;
      if (i === 0 && options.marker) {
        const marker = wrap(this.book.fonts, [options.marker], size, hang)[0] as Line;
        this.book.drawLine(this.info, marker, this.left, baseline, size, options.color);
      }
      this.book.drawLine(this.info, line, this.left + hang, baseline, size, options.color);
      this.y -= leading;
    });
  }

  space(points: number): void {
    this.y -= points;
  }
}

function recipeName(recipe: ExportedRecipe): string {
  return recipe.name.trim() || "Untitled recipe";
}

function hasText(...parts: string[]): boolean {
  return parts.some((p) => p.trim().length > 0);
}

function drawRecipe(book: Book, recipe: ExportedRecipe): number {
  const name = recipeName(recipe);
  const flow = new Flow(book, name);
  const startPage = flow.info.number;

  flow.paragraph([{ text: name, font: "semibold" }], 24, 30, { keepLines: 3 });
  const ruleY = flow.y - 4;
  flow.info.page.drawLine({ start: { x: flow.left, y: ruleY }, end: { x: flow.left + 72, y: ruleY }, thickness: 1, color: RULE });
  flow.space(16);

  if (recipe.status === "draft") {
    flow.paragraph([{ text: "Not finished yet", font: "italic" }], 11, 16, { color: SOFT });
    flow.space(4);
  }
  if (recipe.note.trim()) {
    flow.paragraph([{ text: recipe.note.trim(), font: "italic" }], 12.5, 18);
    flow.space(8);
  }

  const ingredients = recipe.ingredients.filter((i) => hasText(i.amount, i.name, i.note));
  if (ingredients.length > 0) {
    flow.space(6);
    flow.need(22 + 17 * 2);
    flow.paragraph([{ text: "Ingredients", font: "bold" }], 13, 22);
    flow.space(2);
    for (const item of ingredients) {
      const runs: Run[] = [];
      if (item.amount.trim()) runs.push({ text: `${item.amount.trim()} `, font: "semibold" });
      if (item.name.trim()) runs.push({ text: item.name.trim(), font: "regular" });
      if (item.note.trim()) runs.push({ text: ` (${item.note.trim()})`, font: "italic" });
      flow.paragraph(runs, 11.5, 17, { hang: 14, marker: { text: "•", font: "regular" }, keepLines: 1 });
      flow.space(2);
    }
  }

  const steps = recipe.steps.filter((s) => s.text.trim());
  if (steps.length > 0) {
    flow.space(10);
    flow.need(22 + 17 * 2);
    flow.paragraph([{ text: "Steps", font: "bold" }], 13, 22);
    flow.space(2);
    steps.forEach((step, i) => {
      flow.paragraph([{ text: step.text.trim(), font: "regular" }], 11.5, 17, {
        hang: 24,
        marker: { text: `${i + 1}.`, font: "semibold" },
      });
      flow.space(7);
    });
  }
  return startPage;
}

const CONTENTS_SIZE = 12;
const CONTENTS_LEADING = 21;
const NUMBER_ROOM = 40;

interface ContentsEntry {
  lines: Line[];
  recipeIndex: number;
}

type ContentsItem = { kind: "heading"; text: string } | { kind: "entry"; entry: ContentsEntry };

function contentsItems(fonts: Fonts, recipes: ExportedRecipe[]): ContentsItem[] {
  const items: ContentsItem[] = [];
  let draftsStarted = false;
  recipes.forEach((recipe, i) => {
    if (recipe.status === "draft" && !draftsStarted) {
      draftsStarted = true;
      if (i > 0) items.push({ kind: "heading", text: "Not finished yet" });
    }
    items.push({ kind: "entry", entry: { lines: wrap(fonts, [{ text: recipeName(recipe), font: "regular" }], CONTENTS_SIZE, TEXT_WIDTH - NUMBER_ROOM), recipeIndex: i } });
  });
  return items;
}

const CONTENTS_TOP = PAGE_HEIGHT - MARGIN.top - 70;

function itemHeight(item: ContentsItem): number {
  return item.kind === "heading" ? CONTENTS_LEADING * 2 : item.entry.lines.length * CONTENTS_LEADING + 4;
}

/** Splits the contents into pages before any page number is known. */
function paginateContents(items: ContentsItem[]): ContentsItem[][] {
  const pages: ContentsItem[][] = [[]];
  let y = CONTENTS_TOP;
  for (const item of items) {
    const h = itemHeight(item);
    if (y - h < MARGIN.bottom && (pages[pages.length - 1] as ContentsItem[]).length > 0) {
      pages.push([]);
      y = PAGE_HEIGHT - MARGIN.top - 20;
    }
    (pages[pages.length - 1] as ContentsItem[]).push(item);
    y -= h;
  }
  return pages;
}

function drawContents(book: Book, pages: PageInfo[], layout: ContentsItem[][], startPages: number[]): void {
  const { fonts } = book;
  const dot = fonts.width(".", "regular", CONTENTS_SIZE);
  layout.forEach((items, p) => {
    const info = pages[p] as PageInfo;
    const left = Book.left(info.number);
    const right = left + TEXT_WIDTH;
    let y = PAGE_HEIGHT - MARGIN.top - 20;
    if (p === 0) {
      const heading = wrap(fonts, [{ text: "Contents", font: "semibold" }], 24, TEXT_WIDTH)[0] as Line;
      book.drawLine(info, heading, left, PAGE_HEIGHT - MARGIN.top - 24, 24);
      y = CONTENTS_TOP;
    }
    for (const item of items) {
      if (item.kind === "heading") {
        y -= CONTENTS_LEADING * 0.6;
        const line = wrap(fonts, [{ text: item.text, font: "italic" }], CONTENTS_SIZE, TEXT_WIDTH)[0] as Line;
        book.drawLine(info, line, left, y - CONTENTS_SIZE, CONTENTS_SIZE, SOFT);
        y -= CONTENTS_LEADING * 1.4;
        continue;
      }
      const { lines, recipeIndex } = item.entry;
      const number = String(startPages[recipeIndex]);
      lines.forEach((line, i) => {
        const baseline = y - CONTENTS_SIZE;
        book.drawLine(info, line, left, baseline, CONTENTS_SIZE);
        if (i === lines.length - 1) {
          const numberWidth = fonts.width(number, "regular", CONTENTS_SIZE);
          info.page.drawText(number, { x: right - numberWidth, y: baseline, size: CONTENTS_SIZE, font: fonts.f.regular, color: INK });
          // Dot leaders, on a fixed grid so the columns of dots line up.
          const step = dot * 2.2;
          const from = left + line.width + dot * 2;
          const to = right - numberWidth - dot * 2;
          for (let x = Math.ceil((from - left) / step) * step + left; x + dot <= to; x += step) {
            info.page.drawText(".", { x, y: baseline, size: CONTENTS_SIZE, font: fonts.f.regular, color: SOFT });
          }
        }
        y -= CONTENTS_LEADING;
      });
      y -= 4;
    }
  });
}

function drawPageNumbers(book: Book): void {
  for (const info of book.pages) {
    if (info.number < 3 || info.blank) continue;
    const text = String(info.number);
    const size = 10;
    const width = book.fonts.width(text, "regular", size);
    // Outside corner: right on right-hand pages, left on left-hand pages.
    const x = info.number % 2 === 1 ? PAGE_WIDTH - MARGIN.outside - width : MARGIN.outside;
    info.page.drawText(text, { x, y: FOOTER_Y, size, font: book.fonts.f.regular, color: SOFT });
  }
}

function monthYear(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export async function buildBookPdf(options: BookOptions, fontBytes: BookFonts): Promise<BookResult> {
  if (options.recipes.length === 0) throw new Error("The book needs at least one recipe.");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Whole fonts, not subsets: pdf-lib's subsetting can drop accented letters.
  const embed = (bytes: Uint8Array) => doc.embedFont(bytes, { subset: false });
  const fonts = new Fonts({
    regular: await embed(fontBytes.regular),
    italic: await embed(fontBytes.italic),
    semibold: await embed(fontBytes.semibold),
    bold: await embed(fontBytes.bold),
  });
  const book = new Book(doc, fonts);
  const title = options.title.trim() || "Recipes";
  const subtitle = options.subtitle.trim();

  doc.setTitle(fonts.clean(title, "regular"), { showInWindowTitleBar: true });
  doc.setAuthor(fonts.clean(options.author, "regular"));
  doc.setSubject(subtitle ? fonts.clean(subtitle, "regular") : "Recipes");
  doc.setCreator(title);
  doc.setProducer(title);
  doc.setCreationDate(options.printedOn);
  doc.setModificationDate(options.printedOn);

  // 1: title page.
  const titlePage = book.addPage();
  let y = book.centered(titlePage, [{ text: title, font: "bold" }], 36, 44, PAGE_HEIGHT * 0.64);
  y -= 6;
  titlePage.page.drawLine({ start: { x: PAGE_WIDTH / 2 - 36, y }, end: { x: PAGE_WIDTH / 2 + 36, y }, thickness: 1, color: RULE });
  if (subtitle) book.centered(titlePage, [{ text: subtitle, font: "italic" }], 15, 22, y - 34, SOFT);

  // 2: back of the title page.
  const back = book.addPage(true);
  book.centered(back, [{ text: `Printed ${monthYear(options.printedOn)}`, font: "italic" }], 10, 14, MARGIN.bottom, SOFT);

  // 3+: contents, laid out first so the recipes know where they start.
  const layout = paginateContents(contentsItems(fonts, options.recipes));
  const contentsPages = layout.map(() => book.addPage());

  const startPages = options.recipes.map((recipe) => drawRecipe(book, recipe));
  drawContents(book, contentsPages, layout, startPages);

  if (book.pages.length % 2 === 1) book.addPage(true);
  drawPageNumbers(book);

  const bytes = await doc.save();
  return {
    bytes,
    pageCount: book.pages.length,
    contents: options.recipes.map((r, i) => ({ name: recipeName(r), page: startPages[i] as number })),
  };
}
