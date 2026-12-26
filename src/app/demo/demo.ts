import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { handleApi } from "virtual:demo-worker";
import { idbClearPrefix, idbGet, idbSet } from "../idb";
import { appPath } from "../router";
import { DemoD1 } from "./d1";

/**
 * Demo build only (`npm run build:demo`, published on GitHub Pages).
 *
 * There is no server: the real Worker code runs inside the page, on a SQLite
 * database (sql.js) kept in this browser's storage. Requests the app makes
 * to /api/... are answered here instead of going over the network. Nothing
 * leaves the phone, and the passphrase below is public on purpose.
 */
export const DEMO_PASSPHRASE = "try the demo now";
export const DEMO_PERSON = "Madison";

const DB_KEY = "demo:database";
const COOKIE_KEY = "demo:session-cookie";

const NativeResponse = globalThis.Response;

/**
 * Browsers drop Set-Cookie from responses that scripts build, and the Worker
 * signs people in with a cookie. This keeps every header the Worker sets, so
 * the demo can read the cookie and keep it (see CookieJar).
 */
class WorkerResponse extends NativeResponse {
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    super(body, init);
    Object.defineProperty(this, "headers", { value: new Headers(init?.headers) });
  }
}

/** The session cookie the Worker sets, kept the way a browser would keep it. */
class CookieJar {
  private memory: string | null = null;

  /** `key` null keeps the cookie in memory only (used by the demo's own setup steps). */
  constructor(private readonly key: string | null) {}

  header(): string | null {
    const saved = this.key ? safeGet(this.key) : this.memory;
    if (!saved) return null;
    const { pair, expires } = JSON.parse(saved) as { pair: string; expires: number };
    if (expires <= Date.now()) {
      this.write(null);
      return null;
    }
    return pair;
  }

  store(setCookie: string): void {
    const [pair = "", ...attributes] = setCookie.split(";").map((p) => p.trim());
    const maxAge = attributes.find((a) => a.toLowerCase().startsWith("max-age="));
    const seconds = maxAge ? Number(maxAge.slice("max-age=".length)) : 0;
    const value = pair.slice(pair.indexOf("=") + 1);
    this.write(value && seconds > 0 ? JSON.stringify({ pair, expires: Date.now() + seconds * 1000 }) : null);
  }

  private write(value: string | null): void {
    if (!this.key) {
      this.memory = value;
      return;
    }
    try {
      if (value === null) localStorage.removeItem(this.key);
      else localStorage.setItem(this.key, value);
    } catch {
      this.memory = value;
    }
  }
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

let env: { DB: DemoD1; ASSETS: null; PASSPHRASE: string } | null = null;

/**
 * Writes any unsaved change to this browser's storage and waits until it is
 * stored. Set once the database is ready.
 */
let flushSave: () => Promise<void> = async () => undefined;
const deviceJar = new CookieJar(COOKIE_KEY);

/** Hands one request to the Worker, as Cloudflare would. */
async function callWorker(incoming: Request, jar: CookieJar): Promise<Response> {
  if (!env) throw new Error("The demo database is not ready.");
  const method = incoming.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await incoming.arrayBuffer();
  const headers = new Headers(incoming.headers);
  headers.set("Origin", window.location.origin);
  if (body) headers.set("Content-Length", String(body.byteLength));
  const cookie = jar.header();
  if (cookie) headers.set("Cookie", cookie);
  const request = new Request(incoming.url, { method, body });
  // Browsers do not let scripts set Cookie or Origin on a request.
  Object.defineProperty(request, "headers", { value: headers });

  const { response } = await handleApi(request, env);
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("Set-Cookie") ?? ""].filter(Boolean);
  for (const c of setCookies) jar.store(c);
  const out = new Headers(response.headers);
  out.delete("Set-Cookie");
  const payload = response.status === 204 || method === "HEAD" ? null : await response.arrayBuffer();
  return new NativeResponse(payload, { status: response.status, headers: out });
}

/** For the demo's own setup steps: one API call with its own cookie jar. */
async function api<T>(jar: CookieJar, method: string, path: string, body?: unknown): Promise<T> {
  const response = await callWorker(
    new Request(new URL(path, window.location.origin), {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    jar,
  );
  if (!response.ok) throw new Error(`Demo setup: ${method} ${path} answered ${response.status}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

async function addRecipe(
  jar: CookieJar,
  name: string,
  ingredients: [amount: string, name: string][],
  steps: string[],
  finished: boolean,
): Promise<void> {
  const { recipe } = await api<{ recipe: { id: string } }>(jar, "POST", "/api/recipes", { name });
  for (const [amount, ingredient] of ingredients) {
    await api(jar, "POST", `/api/recipes/${recipe.id}/ingredients`, { amount, name: ingredient });
  }
  for (const text of steps) await api(jar, "POST", `/api/recipes/${recipe.id}/steps`, { text });
  if (finished) await api(jar, "PATCH", `/api/recipes/${recipe.id}`, { status: "finished", last_step: 3 });
}

/** A first visit gets a sample recipe for the owner and one for Madison. */
async function addSamples(): Promise<void> {
  const owner = new CookieJar(null);
  await api(owner, "POST", "/api/session", { passphrase: DEMO_PASSPHRASE });
  await addRecipe(
    owner,
    "Sample: Phở bò",
    [
      ["2 kg", "beef bones"],
      ["1", "onion, charred"],
      ["1 thumb", "ginger, charred"],
      ["3", "star anise"],
      ["400 g", "rice noodles"],
    ],
    [
      "Simmer the bones with the charred onion and ginger for at least 6 hours.",
      "Toast the star anise, add it to the broth for the last hour, then strain.",
      "Pour the hot broth over cooked noodles and thin slices of beef.",
    ],
    true,
  );
  const { person } = await api<{ person: { id: number } }>(owner, "POST", "/api/people", { name: DEMO_PERSON });
  const link = await api<{ token: string }>(owner, "POST", "/api/sign-in-links", { person_id: person.id });
  const madison = new CookieJar(null);
  await api(madison, "POST", "/api/session/link", { token: link.token });
  await addRecipe(madison, "Sample: Chè ba màu", [["1 cup", "mung beans"]], [], false);
}

/** Makes a fresh sign-in link for Madison and opens it, as if she tapped it. */
export async function openAsMadison(): Promise<void> {
  const owner = new CookieJar(null);
  await api(owner, "POST", "/api/session", { passphrase: DEMO_PASSPHRASE });
  const { people } = await api<{ people: { id: number; name: string; is_owner: boolean }[] }>(
    owner,
    "GET",
    "/api/people",
  );
  const existing = people.find((p) => !p.is_owner && p.name === DEMO_PERSON) ?? people.find((p) => !p.is_owner);
  const personId =
    existing?.id ??
    (await api<{ person: { id: number } }>(owner, "POST", "/api/people", { name: DEMO_PERSON })).person.id;
  const link = await api<{ token: string }>(owner, "POST", "/api/sign-in-links", { person_id: personId });
  // Opening the link loads the page again, from storage. Save first: the
  // usual save waits 300 ms, and a write started while the page is leaving
  // can be dropped (Safari on iPhone does), which loses the new link.
  await flushSave();
  window.location.assign(`${appPath("/welcome")}#${link.token}`);
}

let resetting = false;

/** Deletes everything the demo kept in this browser and starts again. */
export async function startOver(): Promise<void> {
  resetting = true;
  try {
    localStorage.clear();
  } catch {
    // Storage blocked; nothing to clear.
  }
  await idbClearPrefix("");
  window.location.assign(appPath("/"));
}

/** Loads the database (or makes a new one) and starts answering /api requests. */
export async function installDemo(): Promise<void> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const saved = await idbGet<Uint8Array>(DB_KEY);
  const sqlite = new SQL.Database(saved ?? undefined);
  // D1 enforces foreign keys; SQLite needs asking (again after each export).
  sqlite.run("PRAGMA foreign_keys = ON");
  if (!saved) {
    const migrations = import.meta.glob<string>("../../../migrations/*.sql", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    for (const file of Object.keys(migrations).sort()) sqlite.exec(migrations[file] as string);
  }

  const db = new DemoD1(sqlite);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> = Promise.resolve();
  const save = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (resetting) return pending;
    const bytes = sqlite.export();
    sqlite.run("PRAGMA foreign_keys = ON");
    pending = idbSet(DB_KEY, bytes);
    return pending;
  };
  db.onChange = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 300);
  };
  flushSave = () => (timer !== undefined ? save() : pending);
  const saveNow = (): void => {
    if (timer !== undefined) void save();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveNow();
  });
  // Safari does not always send visibilitychange when the page is left.
  window.addEventListener("pagehide", saveNow);

  env = { DB: db, ASSETS: null, PASSPHRASE: DEMO_PASSPHRASE };
  globalThis.Response = WorkerResponse;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const incoming = new Request(input, init);
    const url = new URL(incoming.url);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return nativeFetch(input, init);
    return callWorker(incoming, deviceJar);
  };

  if (!saved) {
    await addSamples();
    await save();
  }
}
