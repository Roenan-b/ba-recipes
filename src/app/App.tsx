import { useEffect, useState } from "react";
import { APP_TITLE } from "../shared/config";
import type { SessionUser } from "../shared/types";
import { ApiError, clearCachedFor, onSignedOut, request, setCacheOwner } from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Link } from "./components/Link";
import { ToastHost } from "./components/Toast";
import { navigate, useRoute } from "./router";
import { saveQueue } from "./saveQueue";
import { About } from "./screens/About";
import { AnotherDevice } from "./screens/AnotherDevice";
import { Backup } from "./screens/Backup";
import { Book } from "./screens/Book";
import { Deleted } from "./screens/Deleted";
import { Editor } from "./screens/Editor";
import { Home } from "./screens/Home";
import { People } from "./screens/People";
import { Print } from "./screens/Print";
import { RecipeView } from "./screens/RecipeView";
import { SignIn } from "./screens/SignIn";
import { Welcome } from "./screens/Welcome";

type AuthState = "checking" | "signed_in" | "signed_out";
const USER_KEY = "signed-in-user";
/** Set by the first version of the app, before there were accounts. */
const LEGACY_KEY = "signed-in";

function rememberUser(user: SessionUser | null): void {
  try {
    localStorage.removeItem(LEGACY_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // Private browsing: nothing to remember.
  }
}

function lastUser(): SessionUser | null {
  try {
    const value = JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as unknown;
    if (value && typeof value === "object") {
      const u = value as Record<string, unknown>;
      if (typeof u.id === "number" && typeof u.name === "string" && typeof u.is_owner === "boolean") {
        return { id: u.id, name: u.name, is_owner: u.is_owner };
      }
    }
  } catch {
    // Unreadable: treat as signed out.
  }
  return null;
}

/** Points the read cache and the save queue at this person before any screen shows. */
async function switchTo(user: SessionUser): Promise<void> {
  setCacheOwner(user.id);
  await saveQueue.attach(user.id);
}

export function App() {
  const route = useRoute();
  // A sign-in link is handled by its own screen, which signs in itself.
  const [auth, setAuth] = useState<AuthState>(() => (route.name === "welcome" ? "signed_out" : "checking"));
  const [user, setUser] = useState<SessionUser | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    if (auth !== "checking") return;
    let cancelled = false;
    request<{ user: SessionUser }>("GET", "/api/session")
      .then(async ({ user: current }) => {
        await switchTo(current);
        if (cancelled) return;
        rememberUser(current);
        setUser(current);
        setAuth("signed_in");
      })
      .catch(async (err: unknown) => {
        if (err instanceof ApiError && err.kind === "signed_out") {
          rememberUser(null);
          if (!cancelled) setAuth("signed_out");
          return;
        }
        // Offline or the server is busy: if someone was signed in on this
        // phone, show the copies saved on it rather than a sign-in screen.
        const previous = lastUser();
        if (previous) await switchTo(previous);
        if (cancelled) return;
        setUser(previous);
        setAuth(previous ? "signed_in" : "signed_out");
      });
    const stop = onSignedOut(() => {
      rememberUser(null);
      setAuth("signed_out");
    });
    return () => {
      cancelled = true;
      stop();
    };
    // Runs once on start. The welcome screen is only ever the first screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signedIn = async (current: SessionUser) => {
    await switchTo(current);
    rememberUser(current);
    setUser(current);
    setAuth("signed_in");
    // Anything typed before the session ran out is still queued on this phone.
    saveQueue.resume();
  };

  const finishSignOut = async () => {
    setConfirmSignOut(false);
    const leaving = user;
    try {
      await request("DELETE", "/api/session");
    } catch {
      // Signing out locally still works when offline.
    }
    await saveQueue.detach();
    if (leaving) await clearCachedFor(leaving.id);
    rememberUser(null);
    setUser(null);
    setAuth("signed_out");
    navigate({ name: "home" }, { replace: true });
  };

  const signOut = async () => {
    const sent = await saveQueue.flush();
    if (sent) await finishSignOut();
    else setConfirmSignOut(true);
  };

  if (auth === "checking") {
    return (
      <main className="screen">
        <p className="loading">{APP_TITLE}</p>
      </main>
    );
  }

  if (route.name === "welcome") {
    return (
      <>
        <Welcome onSignedIn={signedIn} />
        <ToastHost />
      </>
    );
  }

  // The About page reads the same whether or not anyone is signed in.
  if (route.name === "about") {
    return (
      <>
        <About />
        <ToastHost />
      </>
    );
  }

  if (auth === "signed_out" || !user) {
    return (
      <>
        <SignIn onSignedIn={signedIn} />
        <ToastHost />
      </>
    );
  }

  let screen;
  switch (route.name) {
    case "home":
      screen = <Home user={user} onSignOut={() => void signOut()} />;
      break;
    case "new":
    case "edit":
      // Same element for /new and /recipes/:id/edit/:step, so the screen is
      // not rebuilt when a new draft gets its address.
      screen = <Editor recipeId={route.name === "edit" ? route.id : null} step={route.name === "edit" ? route.step : 1} />;
      break;
    case "view":
      screen = <RecipeView key={route.id} id={route.id} />;
      break;
    case "deleted":
      screen = <Deleted />;
      break;
    case "backup":
      screen = <Backup />;
      break;
    case "print":
      screen = <Print />;
      break;
    case "book":
      screen = <Book user={user} />;
      break;
    case "people":
      screen = user.is_owner ? <People user={user} /> : <NotFound />;
      break;
    case "device":
      screen = <AnotherDevice user={user} />;
      break;
    case "notFound":
      screen = <NotFound />;
      break;
  }

  return (
    <>
      {screen}
      {confirmSignOut && (
        <ConfirmDialog
          title="Some changes haven't saved yet"
          body="They stay on this phone and save the next time you sign in here. Sign out anyway?"
          confirmLabel="Sign out"
          cancelLabel="Stay signed in"
          onConfirm={() => void finishSignOut()}
          onCancel={() => setConfirmSignOut(false)}
        />
      )}
      <ToastHost />
    </>
  );
}

function NotFound() {
  return (
    <main className="screen">
      <h1>This page isn't here</h1>
      <Link to={{ name: "home" }} className="button button--primary">
        Back to my recipes
      </Link>
    </main>
  );
}
