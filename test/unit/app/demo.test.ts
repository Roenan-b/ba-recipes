import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// In Node, sql.js finds its WebAssembly file next to itself; the browser
// build points it at the bundled copy instead.
vi.mock("sql.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("sql.js")>();
  return { default: () => actual.default() };
});

const ORIGIN = "https://demo.example";
const storage = new Map<string, string>();
const opened: string[] = [];
const saved = { fetch: globalThis.fetch, Response: globalThis.Response };
/** Browsers drop Set-Cookie from responses that scripts build; Node does not. */
class BrowserLikeResponse extends saved.Response {
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    const headers = new Headers(init?.headers);
    headers.delete("Set-Cookie");
    super(body, { ...init, headers });
  }
}
// Stands in for the network: the demo must never reach it for /api.
const network = vi.fn(async () => new saved.Response("from the network"));

beforeAll(() => {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("addEventListener", () => undefined);
  globalThis.fetch = network;
  globalThis.Response = BrowserLikeResponse;
  vi.stubGlobal("location", { origin: ORIGIN, assign: (url: string) => opened.push(url) });
  vi.stubGlobal("document", { addEventListener: () => undefined, visibilityState: "visible" });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = saved.fetch;
  globalThis.Response = saved.Response;
});

/** Loads the demo again from what it saved, as a page reload would. */
async function reload() {
  vi.resetModules();
  globalThis.fetch = network;
  globalThis.Response = BrowserLikeResponse;
  const { installDemo } = await import("../../../src/app/demo/demo");
  await installDemo();
}

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(path.startsWith("/") ? `${ORIGIN}${path}` : path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null, res };
}

describe("GitHub Pages demo (Worker running in the page)", () => {
  it("starts with the owner signed out and sample recipes in place", async () => {
    const { installDemo } = await import("../../../src/app/demo/demo");
    await installDemo();
    expect((await call("GET", "/api/session")).status).toBe(401);
  });

  it("signs the owner in with the demo passphrase and keeps the cookie like a browser", async () => {
    const { DEMO_PASSPHRASE } = await import("../../../src/app/demo/demo");
    expect((await call("POST", "/api/session", { passphrase: "wrong passphrase!!" })).status).toBe(401);
    const signIn = await call("POST", "/api/session", { passphrase: DEMO_PASSPHRASE });
    expect(signIn.status).toBe(200);
    expect(signIn.res.headers.get("Set-Cookie")).toBeNull();
    expect(storage.get("demo:session-cookie")).toContain("__Host-session=");
    const session = await call("GET", "/api/session");
    expect(session.body?.user).toMatchObject({ name: "Roe", is_owner: true });
    const list = await call("GET", "/api/recipes");
    expect(JSON.stringify(list.body)).toContain("Sample: Phở bò");
    expect(JSON.stringify(list.body)).not.toContain("Chè ba màu");
  });

  it("saves edits through the real API, including a three-step entry", async () => {
    const created = await call("POST", "/api/recipes", { name: "Bánh xèo" });
    expect(created.status).toBe(201);
    const id = (created.body?.recipe as { id: string }).id;
    expect((await call("POST", `/api/recipes/${id}/ingredients`, { amount: "1 cup", name: "rice flour" })).status).toBe(201);
    expect((await call("POST", `/api/recipes/${id}/steps`, { text: "Fry until crisp." })).status).toBe(201);
    expect((await call("PATCH", `/api/recipes/${id}`, { status: "finished", last_step: 3 })).status).toBe(200);
    const recipe = await call("GET", `/api/recipes/${id}`);
    expect(recipe.body?.recipe).toMatchObject({ name: "Bánh xèo", status: "finished" });
    expect((await call("DELETE", `/api/recipes/${id}`)).status).toBe(204);
    expect((await call("POST", `/api/recipes/${id}/restore`)).status).toBe(200);
  });

  it("Open as Madison signs this browser in as Madison and saves it before the reload", async () => {
    const { openAsMadison } = await import("../../../src/app/demo/demo");
    await openAsMadison();
    expect(opened.pop()).toBe("/");
    // Saved at once, not on the usual 300 ms delay.
    expect(storage.get("demo:database:v2")?.length).toBeGreaterThan(1000);
    await reload();
    const session = await call("GET", "/api/session");
    expect(session.body?.user).toMatchObject({ name: "Madison", is_owner: false });
    const list = JSON.stringify((await call("GET", "/api/recipes")).body);
    expect(list).toContain("Chè ba màu");
    expect(list).not.toContain("Phở bò");
    expect((await call("GET", "/api/people")).status).toBe(403);
    const book = await call("GET", "/api/export");
    expect(JSON.stringify(book.body)).not.toContain("Bánh xèo");
  });

  it("Open as Madison still works with a stale sign-in and earlier failed tries stored", async () => {
    const { openAsMadison } = await import("../../../src/app/demo/demo");
    storage.set(
      "demo:session-cookie",
      JSON.stringify({ pair: "__Host-session=stale.from.an.older.version", expires: Date.now() + 86_400_000 }),
    );
    for (let i = 0; i < 12; i++) await call("POST", "/api/session/link", { token: `not-a-real-link-${i}` });
    await openAsMadison();
    expect(opened.pop()).toBe("/");
    await reload();
    expect((await call("GET", "/api/session")).body?.user).toMatchObject({ name: "Madison" });
  });

  it("signs out", async () => {
    expect((await call("DELETE", "/api/session")).status).toBe(204);
    expect(storage.has("demo:session-cookie")).toBe(false);
    expect((await call("GET", "/api/session")).status).toBe(401);
  });

  it("answers every /api request in the page and passes other requests to the network", async () => {
    expect(network).not.toHaveBeenCalled();
    const res = await fetch(`${ORIGIN}/ba-recipes/icons/icon-192.png`);
    expect(await res.text()).toBe("from the network");
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("keeps the demo's recipes in this browser's storage for the next visit", async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const bytes = Uint8Array.from(atob(storage.get("demo:database:v2") ?? ""), (c) => c.charCodeAt(0));
    expect(bytes.byteLength).toBeGreaterThan(0);
    const SQL = await (await import("sql.js")).default();
    const copy = new SQL.Database(bytes);
    const names = copy.exec("SELECT name FROM recipes ORDER BY name")[0]?.values.flat();
    expect(names).toEqual(["Bánh xèo", "Sample: Chè ba màu", "Sample: Phở bò"]);
  });

  it("Start over deletes everything and the next load starts fresh with the samples", async () => {
    const { startOver } = await import("../../../src/app/demo/demo");
    await startOver();
    expect(opened.pop()).toBe("/");
    expect(storage.has("demo:database:v2")).toBe(false);
    await reload();
    expect((await call("GET", "/api/session")).status).toBe(401);
    const { DEMO_PASSPHRASE } = await import("../../../src/app/demo/demo");
    expect((await call("POST", "/api/session", { passphrase: DEMO_PASSPHRASE })).status).toBe(200);
    const list = JSON.stringify((await call("GET", "/api/recipes")).body);
    expect(list).toContain("Sample: Phở bò");
    expect(list).not.toContain("Bánh xèo");
  });
});
