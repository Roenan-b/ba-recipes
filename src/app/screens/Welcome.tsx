import { useEffect, useState } from "react";
import { APP_TITLE, DEDICATION } from "../../shared/config";
import type { SessionUser } from "../../shared/types";
import { ApiError, request } from "../api";
import { useTitle } from "../hooks";
import { appPath, navigate } from "../router";
import { saveQueue } from "../saveQueue";

/**
 * Each link works once, so remember the attempt per token. React runs effects
 * twice in development, and a second request would find the link used up.
 */
const attempts = new Map<string, Promise<SessionUser>>();

function redeem(token: string): Promise<SessionUser> {
  let attempt = attempts.get(token);
  if (!attempt) {
    attempt = saveQueue
      .detach()
      .then(() => request<{ user: SessionUser }>("POST", "/api/session/link", { token }))
      .then(({ user }) => user);
    attempts.set(token, attempt);
  }
  return attempt;
}

/** Reads the secret from the address and clears it, so it is not left in the history. */
function takeToken(): string {
  const token = window.location.hash.replace(/^#/, "");
  if (token) history.replaceState(null, "", appPath("/welcome"));
  return token;
}

let pendingToken: string | null = null;

/**
 * The screen a sign-in link opens: /welcome#<secret>. The secret sits after
 * the #, so the browser never sends it in the address; the app sends it in
 * the body of one request.
 */
export function Welcome({ onSignedIn }: { onSignedIn: (user: SessionUser) => Promise<void> }) {
  const [token] = useState(() => {
    if (pendingToken === null) pendingToken = takeToken();
    return pendingToken;
  });
  const [failure, setError] = useState<string | null>(null);
  const error = token
    ? failure
    : "This sign-in link is missing its secret part. Open the whole link Roe sent you, or ask for a new one.";
  useTitle(`Welcome · ${APP_TITLE}`);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    redeem(token)
      .then(async (user) => {
        if (cancelled) return;
        await onSignedIn(user);
        navigate({ name: "home" }, { replace: true });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === "link_expired") {
          setError("This sign-in link has expired or was already used. Ask Roe for a new one.");
        } else if (err instanceof ApiError && err.code === "locked_out") {
          setError("Too many tries. Please wait 15 minutes, then open the link again.");
        } else if (err instanceof ApiError && err.kind === "offline") {
          attempts.delete(token);
          setError("No internet connection. Connect, then open the link again.");
        } else {
          attempts.delete(token);
          setError("Something went wrong on our side. Please open the link again in a minute.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, onSignedIn]);

  return (
    <main className="screen sign-in">
      <h1 className="app-title">{APP_TITLE}</h1>
      <p className="dedication">{DEDICATION}</p>
      {error ? (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <a href={appPath("/")} className="button button--secondary button--wide">
            Go to the sign-in page
          </a>
        </>
      ) : (
        <p className="loading" role="status">
          Signing you in...
        </p>
      )}
    </main>
  );
}
