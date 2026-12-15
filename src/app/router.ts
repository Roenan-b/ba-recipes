import { useSyncExternalStore } from "react";

/**
 * A tiny history-API router. Each entry step is its own URL, so the browser
 * Back button moves between steps (UX-8).
 */
export type Route =
  | { name: "home" }
  | { name: "new" }
  | { name: "edit"; id: string; step: 1 | 2 | 3 }
  | { name: "view"; id: string }
  | { name: "deleted" }
  | { name: "backup" }
  | { name: "print" }
  | { name: "book" }
  | { name: "people" }
  | { name: "device" }
  | { name: "welcome" }
  | { name: "about" }
  | { name: "notFound" };

const ID = "([0-9a-fA-F-]{36})";

/**
 * Where the app lives on its site: "" for the real app, which is served from
 * the top of its own address, and "/ba-recipes" for the GitHub Pages demo.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

/** An address inside the app, such as "/welcome", as the browser needs it. */
export function appPath(path: string): string {
  return `${BASE}${path}`;
}

function stripBase(pathname: string): string {
  if (!BASE) return pathname;
  if (pathname === BASE) return "/";
  return pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : pathname;
}

export function parseRoute(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { name: "home" };
  if (pathname === "/new") return { name: "new" };
  if (pathname === "/deleted") return { name: "deleted" };
  if (pathname === "/backup") return { name: "backup" };
  if (pathname === "/print") return { name: "print" };
  if (pathname === "/book") return { name: "book" };
  if (pathname === "/people") return { name: "people" };
  if (pathname === "/another-device") return { name: "device" };
  if (pathname === "/welcome") return { name: "welcome" };
  if (pathname === "/about") return { name: "about" };
  const edit = pathname.match(new RegExp(`^/recipes/${ID}/edit/([123])$`));
  if (edit) return { name: "edit", id: (edit[1] as string).toLowerCase(), step: Number(edit[2]) as 1 | 2 | 3 };
  const view = pathname.match(new RegExp(`^/recipes/${ID}$`));
  if (view) return { name: "view", id: (view[1] as string).toLowerCase() };
  return { name: "notFound" };
}

export function pathFor(route: Route): string {
  switch (route.name) {
    case "home":
      return "/";
    case "new":
      return "/new";
    case "edit":
      return `/recipes/${route.id}/edit/${route.step}`;
    case "view":
      return `/recipes/${route.id}`;
    case "deleted":
      return "/deleted";
    case "backup":
      return "/backup";
    case "print":
      return "/print";
    case "book":
      return "/book";
    case "people":
      return "/people";
    case "device":
      return "/another-device";
    case "welcome":
      return "/welcome";
    case "about":
      return "/about";
    case "notFound":
      return "/";
  }
}

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") window.addEventListener("popstate", notify);

/** The address to put in a link or the address bar for a screen. */
export function hrefFor(route: Route): string {
  return appPath(pathFor(route));
}

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const path = hrefFor(route);
  if (options.replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  window.scrollTo(0, 0);
  notify();
}

/** Changes the address bar without re-rendering the current screen. */
export function replaceUrlSilently(route: Route): void {
  history.replaceState(null, "", hrefFor(route));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRoute(): Route {
  const path = useSyncExternalStore(subscribe, () => window.location.pathname);
  return parseRoute(stripBase(path));
}
