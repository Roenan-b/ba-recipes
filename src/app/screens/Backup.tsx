import { useState } from "react";
import type { ExportFile } from "../../shared/types";
import { request } from "../api";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";
import { downloadFile, printableDocument } from "../printable";
import { navigate } from "../router";
import { saveQueue } from "../saveQueue";

/** FR-10: every recipe as a JSON file and as a printable page. */
export function Backup() {
  const [busy, setBusy] = useState<"json" | "html" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useTitle("Save a copy");

  const fetchExport = async (): Promise<ExportFile | null> => {
    try {
      await saveQueue.flush();
      return await request<ExportFile>("GET", "/api/export");
    } catch {
      setMessage("Can't make a copy right now. Check the internet connection and try again.");
      return null;
    }
  };

  const save = async (kind: "json" | "html") => {
    setBusy(kind);
    setMessage(null);
    const file = await fetchExport();
    setBusy(null);
    if (!file) return;
    const day = file.exported_at.slice(0, 10);
    if (kind === "json") {
      downloadFile(`ba-recipes-${day}.json`, `${JSON.stringify(file, null, 2)}\n`, "application/json;charset=utf-8");
    } else {
      downloadFile(`ba-recipes-${day}.html`, printableDocument(file), "text/html;charset=utf-8");
    }
    setMessage(`Saved ${file.recipes.length} ${file.recipes.length === 1 ? "recipe" : "recipes"}. Look in your Downloads.`);
  };

  return (
    <main className="screen">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>Save a copy of all recipes</h1>
      <p>Keep a copy somewhere safe, like your email or a USB stick, so the recipes never depend on this website.</p>
      <div className="stack">
        <button type="button" className="button button--primary button--wide" disabled={busy !== null} onClick={() => void save("html")}>
          {busy === "html" ? "Making the copy..." : "Download a printable copy"}
        </button>
        <button type="button" className="button button--secondary button--wide" onClick={() => navigate({ name: "print" })}>
          Open the printable page
        </button>
        <button type="button" className="button button--secondary button--wide" disabled={busy !== null} onClick={() => void save("json")}>
          {busy === "json" ? "Making the copy..." : "Download a data copy (for restoring)"}
        </button>
      </div>
      {message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
    </main>
  );
}
