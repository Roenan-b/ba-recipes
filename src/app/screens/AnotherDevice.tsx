import { useState } from "react";
import type { SessionUser, SignInLink } from "../../shared/types";
import { ApiError, request } from "../api";
import { Link } from "../components/Link";
import { ShareLink } from "../components/ShareLink";
import { useTitle } from "../hooks";

/** Lets anyone sign in to their own recipes on a second phone or computer. */
export function AnotherDevice({ user }: { user: SessionUser }) {
  const [link, setLink] = useState<SignInLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useTitle("Use on another device");

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      setLink(await request<SignInLink>("POST", "/api/sign-in-links", {}));
    } catch (err) {
      setError(
        err instanceof ApiError && err.kind === "offline"
          ? "No internet connection. Connect and try again."
          : "Couldn't make a link right now. Please try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen">
      <Link to={{ name: "home" }} className="back-link">
        ‹ All recipes
      </Link>
      <h1>Use on another phone or computer</h1>
      <p>
        Make a link, send it to yourself (by text or email), and open it on the other phone or computer. Your recipes show up
        there too.
      </p>
      <button type="button" className="button button--primary button--wide" disabled={busy} onClick={() => void make()}>
        {busy ? "Making the link..." : link ? "Make another link" : "Make a sign-in link"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {link && <ShareLink link={link} forName={user.name} />}
    </main>
  );
}
