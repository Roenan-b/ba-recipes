import { useEffect, useState } from "react";
import type { Recipe } from "../../shared/types";
import { ApiError, forgetCached, getCached, request } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Link } from "../components/Link";
import { showToast } from "../components/Toast";
import { useTitle } from "../hooks";
import { applyPending } from "../queueCore";
import { navigate } from "../router";
import { saveQueue } from "../saveQueue";

/** Read-only recipe page (FR-8) with Edit and Delete (FR-9). */
export function RecipeView({ id }: { id: string }) {
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [error, setError] = useState<"missing" | "offline" | null>(null);
  const [stale, setStale] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useTitle(recipe?.name ?? "Recipe");

  useEffect(() => {
    let cancelled = false;
    getCached<{ recipe: Recipe }>(`/api/recipes/${id}`)
      .then(({ data, stale }) => {
        if (cancelled) return;
        setRecipe(applyPending(data.recipe, saveQueue.pending(id)));
        setStale(stale);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError && err.kind === "rejected" ? "missing" : "offline");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const remove = async () => {
    setConfirming(false);
    try {
      await saveQueue.flush();
      await request("DELETE", `/api/recipes/${id}`);
      forgetCached("/api/recipes");
      const name = recipe?.name ?? "The recipe";
      navigate({ name: "home" }, { replace: true });
      showToast(`${name} moved to Recently deleted.`, {
        label: "Undo",
        run: () => {
          void request("POST", `/api/recipes/${id}/restore`)
            .then(() => {
              forgetCached("/api/recipes");
              navigate({ name: "view", id });
            })
            .catch(() => showToast("Couldn't undo just now. You can restore it from Recently deleted."));
        },
      });
    } catch {
      showToast("Couldn't delete it just now. Check the internet connection and try again.");
    }
  };

  if (error) {
    return (
      <main className="screen">
        <h1>{error === "missing" ? "This recipe isn't here any more" : "Can't open this recipe right now"}</h1>
        <p>
          {error === "missing"
            ? "It may have been deleted. Look in Recently deleted on the home screen."
            : "Check the internet connection and try again."}
        </p>
        <Link to={{ name: "home" }} className="button button--primary">
          Back to my recipes
        </Link>
      </main>
    );
  }

  if (!recipe) {
    return (
      <main className="screen">
        <p className="loading">Opening the recipe...</p>
      </main>
    );
  }

  const ingredients = recipe.ingredients.filter((i) => i.amount || i.name || i.note);
  const steps = recipe.steps.filter((s) => s.text.trim());

  return (
    <main className="screen recipe-view">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>{recipe.name}</h1>
      {recipe.note && <p className="recipe-view__note">{recipe.note}</p>}
      {stale && <p className="hint">No connection. This is the copy saved on this phone.</p>}

      {ingredients.length > 0 && (
        <section aria-labelledby="view-ingredients">
          <h2 id="view-ingredients">Ingredients</h2>
          <ul className="ingredient-list">
            {ingredients.map((i) => (
              <li key={i.id}>
                {i.amount && <strong>{i.amount} </strong>}
                {i.name}
                {i.note && <span className="ingredient-list__note"> ({i.note})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {steps.length > 0 && (
        <section aria-labelledby="view-steps">
          <h2 id="view-steps">Steps</h2>
          <ol className="step-list">
            {steps.map((s) => (
              <li key={s.id}>{s.text}</li>
            ))}
          </ol>
        </section>
      )}

      <div className="recipe-view__actions">
        <button type="button" className="button button--primary" onClick={() => navigate({ name: "edit", id, step: 1 })}>
          Edit
        </button>
        <button type="button" className="button button--danger-quiet" onClick={() => setConfirming(true)}>
          Delete
        </button>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Delete ${recipe.name}?`}
          body="It goes to Recently deleted, where you can bring it back for 30 days."
          confirmLabel="Delete"
          cancelLabel="Keep it"
          danger
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </main>
  );
}
