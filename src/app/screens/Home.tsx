import { useEffect, useMemo, useState } from "react";
import { APP_TITLE, DEDICATION, WELCOME_LINE } from "../../shared/config";
import { fold } from "../../shared/fold";
import type { RecipeList, RecipeSummary, SessionUser } from "../../shared/types";
import { LIMITS } from "../../shared/validation";
import { ApiError, getCached, request } from "../api";
import { useDebounced, useTitle } from "../hooks";
import { Link } from "../components/Link";
import { navigate } from "../router";
import { saveQueue } from "../saveQueue";


/** Recipes started on this device that have not reached the server yet. */
function localDrafts(known: Set<string>): RecipeSummary[] {
  return saveQueue
    .all()
    .flatMap((op) =>
      op.type === "createRecipe" && !known.has(op.id)
        ? [{ id: op.id, name: op.body.name, note: op.body.note ?? "", status: "draft" as const, last_step: 1, created_at: 0, updated_at: 0 }]
        : [],
    );
}

/** Home screen: drafts to resume (FR-6), the alphabetical list and search (FR-7). */
export function Home({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const [list, setList] = useState<RecipeList | null>(null);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query.trim(), 250);
  const [results, setResults] = useState<RecipeList | null>(null);
  const [searchOffline, setSearchOffline] = useState(false);
  useTitle(APP_TITLE);

  useEffect(() => {
    let cancelled = false;
    getCached<RecipeList>("/api/recipes")
      .then(({ data, stale }) => {
        if (cancelled) return;
        setList(data);
        setStale(stale);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!debounced) return;
    let cancelled = false;
    request<RecipeList>("GET", `/api/recipes?q=${encodeURIComponent(debounced)}`)
      .then((data) => {
        if (cancelled) return;
        setResults(data);
        setSearchOffline(false);
      })
      .catch((err: unknown) => {
        if (cancelled || !list) return;
        // Offline: match dish names in the copy already on this phone.
        if (err instanceof ApiError && err.kind !== "rejected") {
          const needle = fold(debounced);
          const match = (r: RecipeSummary) => fold(r.name).includes(needle);
          setResults({ drafts: list.drafts.filter(match), recipes: list.recipes.filter(match) });
          setSearchOffline(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, list]);

  const drafts = useMemo(() => {
    if (!list) return [];
    const known = new Set([...list.drafts, ...list.recipes].map((r) => r.id));
    return [...localDrafts(known), ...list.drafts];
  }, [list]);

  const searching = debounced.length > 0 ? results : null;
  const shown = searching ?? (list ? { drafts, recipes: list.recipes } : null);
  const empty = list !== null && drafts.length === 0 && list.recipes.length === 0;

  return (
    <main className="screen home">
      <header className="home__header">
        <h1 className="app-title">{APP_TITLE}</h1>
        <p className="dedication">{DEDICATION}</p>
        <p className="signed-in-as">Signed in as {user.name}</p>
      </header>

      {empty && <p className="welcome">{WELCOME_LINE}</p>}

      <button type="button" className="button button--primary button--wide button--big" onClick={() => navigate({ name: "new" })}>
        Add a recipe
      </button>

      {failed && !list && <p className="error">Can't load the recipes right now. Check the internet connection.</p>}
      {stale && <p className="hint">No connection. Showing the recipes saved on this phone.</p>}

      {!empty && list && (
        <label className="field search">
          <span className="field__label">Find a recipe</span>
          <input
            type="search"
            value={query}
            maxLength={LIMITS.searchQuery}
            placeholder="Dish or ingredient"
            enterKeyHint="search"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {searching && searchOffline && <p className="hint">No connection, so only dish names are searched.</p>}

      {shown && shown.drafts.length > 0 && (
        <section aria-labelledby="drafts-heading" className="list-section">
          <h2 id="drafts-heading">Keep working on</h2>
          <ul className="recipe-list">
            {shown.drafts.map((r) => (
              <li key={r.id}>
                <Link to={{ name: "edit", id: r.id, step: (Math.min(3, Math.max(1, r.last_step)) as 1 | 2 | 3) }} className="recipe-link recipe-link--draft">
                  <span className="recipe-link__name">{r.name || "Untitled"}</span>
                  <span className="recipe-link__meta">Not finished yet</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shown && (shown.recipes.length > 0 || searching) && (
        <section aria-labelledby="recipes-heading" className="list-section">
          <h2 id="recipes-heading">{searching ? "Recipes found" : "Recipes"}</h2>
          {shown.recipes.length === 0 && shown.drafts.length === 0 ? (
            <p>No recipe matches "{debounced}".</p>
          ) : (
            <ul className="recipe-list">
              {shown.recipes.map((r) => (
                <li key={r.id}>
                  <Link to={{ name: "view", id: r.id }} className="recipe-link">
                    <span className="recipe-link__name">{r.name}</span>
                    {r.note && <span className="recipe-link__meta">{r.note}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!empty && list && (
        <Link to={{ name: "book" }} className="button button--secondary button--wide">
          Make a printed book (PDF)
        </Link>
      )}

      <footer className="home__footer">
        {user.is_owner && (
          <Link to={{ name: "people" }} className="footer-link">
            People and sign-in links
          </Link>
        )}
        <Link to={{ name: "device" }} className="footer-link">
          Use on another phone or computer
        </Link>
        <Link to={{ name: "deleted" }} className="footer-link">
          Recently deleted
        </Link>
        <Link to={{ name: "backup" }} className="footer-link">
          Save a copy of all recipes
        </Link>
        <Link to={{ name: "about" }} className="footer-link">
          About Ba's Recipes
        </Link>
        <button type="button" className="footer-link footer-link--button" onClick={onSignOut}>
          Sign out
        </button>
      </footer>
    </main>
  );
}
