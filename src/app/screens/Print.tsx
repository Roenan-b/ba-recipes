import { useEffect, useState } from "react";
import { APP_TITLE, DEDICATION } from "../../shared/config";
import type { ExportFile } from "../../shared/types";
import { request } from "../api";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";
import { printableRecipes } from "../printable";

/** All recipes on one page, laid out for paper (FR-10). */
export function Print() {
  const [file, setFile] = useState<ExportFile | null>(null);
  const [failed, setFailed] = useState(false);
  useTitle(`${APP_TITLE} · printable copy`);

  useEffect(() => {
    request<ExportFile>("GET", "/api/export")
      .then(setFile)
      .catch(() => setFailed(true));
  }, []);

  return (
    <main className="screen print-page">
      <div className="no-print">
        <Link to={{ name: "backup" }} className="back-link">
          ‹ Back
        </Link>
        <button type="button" className="button button--primary button--wide" disabled={!file} onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      <h1 className="app-title">{APP_TITLE}</h1>
      <p className="dedication">{DEDICATION}</p>
      {failed && <p className="error">Can't load the recipes right now. Check the internet connection.</p>}
      {file &&
        printableRecipes(file).map((r) => (
          <article key={r.id} className="print-recipe">
            <h2>
              {r.name || "Untitled"}
              {r.status === "draft" && <span className="print-recipe__draft"> (not finished yet)</span>}
            </h2>
            {r.note && <p className="recipe-view__note">{r.note}</p>}
            {r.ingredients.some((i) => i.name || i.amount) && (
              <>
                <h3>Ingredients</h3>
                <ul className="ingredient-list">
                  {r.ingredients
                    .filter((i) => i.amount || i.name || i.note)
                    .map((i) => (
                      <li key={i.id}>
                        {i.amount && <strong>{i.amount} </strong>}
                        {i.name}
                        {i.note && <span className="ingredient-list__note"> ({i.note})</span>}
                      </li>
                    ))}
                </ul>
              </>
            )}
            {r.steps.some((s) => s.text.trim()) && (
              <>
                <h3>Steps</h3>
                <ol className="step-list">
                  {r.steps
                    .filter((s) => s.text.trim())
                    .map((s) => (
                      <li key={s.id}>{s.text}</li>
                    ))}
                </ol>
              </>
            )}
          </article>
        ))}
    </main>
  );
}
