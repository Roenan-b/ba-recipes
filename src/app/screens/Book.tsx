import { type FormEvent, useState } from "react";
import { APP_TITLE, DEDICATION } from "../../shared/config";
import type { ExportFile, SessionUser } from "../../shared/types";
import { ApiError, request } from "../api";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";
import { downloadFile, printableRecipes } from "../printable";
import { saveQueue } from "../saveQueue";

function fileName(title: string, day: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "recipes"}-book-${day}.pdf`;
}

/** Makes every recipe of the signed-in person into a print-ready PDF book. */
export function Book({ user }: { user: SessionUser }) {
  const [title, setTitle] = useState(APP_TITLE);
  const [subtitle, setSubtitle] = useState(DEDICATION);
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  useTitle("Make a printed book");

  const make = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const sent = await saveQueue.flush();
      if (!sent) {
        setMessage({ text: "Some changes haven't saved yet. Connect to the internet and try again, so the book has everything.", error: true });
        return;
      }
      const file = await request<ExportFile>("GET", "/api/export");
      const recipes = printableRecipes(file).filter((r) => includeDrafts || r.status === "finished");
      if (recipes.length === 0) {
        setMessage({
          text: includeDrafts ? "There are no recipes to put in the book yet." : "No finished recipes yet. Finish one, or tick the box to include unfinished ones.",
          error: true,
        });
        return;
      }
      // Loaded only when needed: the PDF code and fonts are about 1.5 MB.
      const [{ buildBookPdf }, { loadBookFonts }] = await Promise.all([import("../book/bookPdf"), import("../book/loadFonts")]);
      const book = await buildBookPdf({ title, subtitle, author: user.name, recipes, printedOn: new Date() }, await loadBookFonts());
      downloadFile(fileName(title, file.exported_at.slice(0, 10)), book.bytes, "application/pdf");
      setMessage({
        text: `Your book is ready: ${recipes.length} ${recipes.length === 1 ? "recipe" : "recipes"} on ${book.pageCount} pages. Look in your Downloads.`,
        error: false,
      });
    } catch (err) {
      setMessage({
        text:
          err instanceof ApiError && err.kind === "offline"
            ? "No internet connection. Connect and try again."
            : "Couldn't make the book right now. Please try again in a minute.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>Make a printed book</h1>
      <p>
        This makes one PDF file with all your recipes: a title page, a list of contents with page numbers, and each recipe on
        its own page. It is sized for US Letter (8.5 by 11 inches), ready to upload to a printing service.
      </p>
      <form onSubmit={(e) => void make(e)} noValidate>
        <label className="field">
          <span className="field__label">Title on the cover page</span>
          <input type="text" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">Line under the title (optional)</span>
          <input type="text" value={subtitle} maxLength={160} onChange={(e) => setSubtitle(e.target.value)} />
        </label>
        <label className="choice">
          <input type="checkbox" checked={includeDrafts} onChange={(e) => setIncludeDrafts(e.target.checked)} />
          <span>Include recipes that aren't finished yet</span>
        </label>
        <button type="submit" className="button button--primary button--wide" disabled={busy}>
          {busy ? "Making the book..." : "Download the book (PDF)"}
        </button>
      </form>
      {message && (
        <p className={message.error ? "error" : "hint"} role={message.error ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </main>
  );
}
