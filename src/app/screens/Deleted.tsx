import { useEffect, useState } from "react";
import { DELETED_RETENTION_DAYS } from "../../shared/config";
import type { DeletedRecipe } from "../../shared/types";
import { forgetCached, request } from "../api";
import { Link } from "../components/Link";
import { showToast } from "../components/Toast";
import { useTitle } from "../hooks";
import { navigate } from "../router";

const DAY_MS = 24 * 60 * 60 * 1000;

function daysLeft(deletedAt: number, now: number): number {
  return Math.max(1, Math.ceil((deletedAt + DELETED_RETENTION_DAYS * DAY_MS - now) / DAY_MS));
}

/** Recently deleted: one tap brings a recipe back (FR-9). */
export function Deleted() {
  const [items, setItems] = useState<DeletedRecipe[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now] = useState(Date.now);
  useTitle("Recently deleted");

  useEffect(() => {
    request<{ deleted: DeletedRecipe[] }>("GET", "/api/recipes?deleted=1")
      .then((data) => setItems(data.deleted))
      .catch(() => setFailed(true));
  }, []);

  const restore = async (item: DeletedRecipe) => {
    try {
      await request("POST", `/api/recipes/${item.id}/restore`);
      forgetCached("/api/recipes");
      setItems((list) => list?.filter((r) => r.id !== item.id) ?? null);
      showToast(`${item.name || "The recipe"} is back.`, {
        label: "Open it",
        run: () => navigate(item.status === "finished" ? { name: "view", id: item.id } : { name: "edit", id: item.id, step: 1 }),
      });
    } catch {
      showToast("Couldn't bring it back just now. Check the internet connection and try again.");
    }
  };

  return (
    <main className="screen">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>Recently deleted</h1>
      <p>Deleted recipes stay here for {DELETED_RETENTION_DAYS} days, then they are gone for good.</p>
      {failed && <p className="error">Can't load this list right now. Check the internet connection.</p>}
      {items && items.length === 0 && <p>Nothing here. No recipes were deleted in the last {DELETED_RETENTION_DAYS} days.</p>}
      {items && items.length > 0 && (
        <ul className="deleted-list">
          {items.map((item) => {
            const left = daysLeft(item.deleted_at, now);
            return (
              <li key={item.id} className="deleted-item">
                <span className="deleted-item__text">
                  <span className="recipe-link__name">{item.name || "Untitled"}</span>
                  <span className="recipe-link__meta">
                    {left === 1 ? "1 day left" : `${left} days left`}
                  </span>
                </span>
                <button type="button" className="button button--secondary" onClick={() => void restore(item)}>
                  Restore
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
