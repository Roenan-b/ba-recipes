import { useEffect, useState } from "react";
import { APP_TITLE } from "../shared/config";
import { ApiError, onSignedOut, request } from "./api";
import { Link } from "./components/Link";
import { ToastHost } from "./components/Toast";
import { useRoute } from "./router";
import { saveQueue } from "./saveQueue";
import { Backup } from "./screens/Backup";
import { Deleted } from "./screens/Deleted";
import { Editor } from "./screens/Editor";
import { Home } from "./screens/Home";
import { Print } from "./screens/Print";
import { RecipeView } from "./screens/RecipeView";
import { SignIn } from "./screens/SignIn";

type AuthState = "checking" | "signed_in" | "signed_out";
const SIGNED_IN_KEY = "signed-in";

function rememberSignedIn(value: boolean): void {
  try {
    if (value) localStorage.setItem(SIGNED_IN_KEY, "1");
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {
    // Private browsing: nothing to remember.
  }
}

function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === "1";
  } catch {
    return false;
  }
}

export function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const route = useRoute();

  useEffect(() => {
    request("GET", "/api/session")
      .then(() => {
        rememberSignedIn(true);
        setAuth("signed_in");
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "signed_out") {
          rememberSignedIn(false);
          setAuth("signed_out");
        } else {
          // Offline or the server is busy: if this phone was signed in before,
          // show the copies saved on it rather than a sign-in screen.
          setAuth(wasSignedIn() ? "signed_in" : "signed_out");
        }
      });
    return onSignedOut(() => {
      rememberSignedIn(false);
      setAuth("signed_out");
    });
  }, []);

  const signedIn = () => {
    rememberSignedIn(true);
    setAuth("signed_in");
    // Anything typed while signed out is still queued on this phone.
    saveQueue.resume();
  };

  const signOut = async () => {
    await saveQueue.flush();
    try {
      await request("DELETE", "/api/session");
    } catch {
      // Signing out locally still works when offline.
    }
    rememberSignedIn(false);
    setAuth("signed_out");
  };

  if (auth === "checking") {
    return (
      <main className="screen">
        <p className="loading">{APP_TITLE}</p>
      </main>
    );
  }

  if (auth === "signed_out") {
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
      screen = <Home onSignOut={() => void signOut()} />;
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
    case "notFound":
      screen = (
        <main className="screen">
          <h1>This page isn't here</h1>
          <Link to={{ name: "home" }} className="button button--primary">
            Back to my recipes
          </Link>
        </main>
      );
      break;
  }

  return (
    <>
      {screen}
      <ToastHost />
    </>
  );
}
