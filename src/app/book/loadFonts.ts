/**
 * The book's font files. Vite gives them hashed names under /assets/, so the
 * service worker keeps a copy and the book can be made again offline.
 */
import bold from "./fonts/Lora-Bold.ttf?url";
import italic from "./fonts/Lora-Italic.ttf?url";
import regular from "./fonts/Lora-Regular.ttf?url";
import semibold from "./fonts/Lora-SemiBold.ttf?url";
import type { BookFonts } from "./bookPdf";

async function bytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function loadBookFonts(): Promise<BookFonts> {
  const [r, i, s, b] = await Promise.all([bytes(regular), bytes(italic), bytes(semibold), bytes(bold)]);
  return { regular: r, italic: i, semibold: s, bold: b };
}
