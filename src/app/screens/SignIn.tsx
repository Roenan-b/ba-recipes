import { type FormEvent, useState } from "react";
import { APP_TITLE, DEDICATION } from "../../shared/config";
import type { SessionUser } from "../../shared/types";
import { ApiError, request } from "../api";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";
import { saveQueue } from "../saveQueue";

/**
 * Sign-in screen. Family members sign in with the link Roe sends them; only
 * the owner of the book signs in here with the passphrase (SEC-1). Errors
 * are in plain words (UX-4).
 */
export function SignIn({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useTitle(`Sign in · ${APP_TITLE}`);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim()) {
      setError("Type the passphrase first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveQueue.detach();
      const { user } = await request<{ user: SessionUser }>("POST", "/api/session", { passphrase });
      setPassphrase("");
      onSignedIn(user);
    } catch (err) {
      if (err instanceof ApiError && err.code === "wrong_passphrase") {
        setError(
          err.body.locked
            ? "That passphrase isn't right. Too many tries, so please wait 15 minutes and try again."
            : "That passphrase isn't right. Please check it and try again.",
        );
      } else if (err instanceof ApiError && err.code === "locked_out") {
        setError("Too many tries. Please wait 15 minutes and try again.");
      } else if (err instanceof ApiError && err.code === "not_configured") {
        setError("The recipe book isn't set up yet. Ask Roe to finish setting it up.");
      } else if (err instanceof ApiError && err.kind === "offline") {
        setError("No internet connection. Connect and try again.");
      } else {
        setError("Something went wrong on our side. Please try again in a minute.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen sign-in">
      <h1 className="app-title">{APP_TITLE}</h1>
      <p className="dedication">{DEDICATION}</p>
      <p>To start your own recipes, open the sign-in link Roe sent you. Ask Roe for one if you don't have it.</p>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <label className="field">
          <span className="field__label">Owner passphrase</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "sign-in-error" : undefined}
          />
        </label>
        {error && (
          <p id="sign-in-error" className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button--primary button--wide" disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <p className="hint">The passphrase is only for the owner of the book. You only need to sign in once on each phone or computer.</p>
      <Link to={{ name: "about" }} className="footer-link">
        About Ba's Recipes
      </Link>
    </main>
  );
}
