import { afterEach, describe, expect, it, vi } from "vitest";
import { saveQueue } from "../../../src/app/saveQueue";

const A = "11111111-1111-4111-8111-111111111111";
const B = "33333333-3333-4333-8333-333333333333";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// In Node there is no IndexedDB, so the queue keeps its copy in memory, which
// is enough to check whose changes it holds.
describe("save queue on a shared phone", () => {
  it("keeps each person's unsent changes apart and never sends them under someone else's session", async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
      sent.push(`${init.method} ${path} ${String(init.body)}`);
      return Promise.reject(new TypeError("offline"));
    });

    await saveQueue.attach(1);
    saveQueue.add({ type: "createRecipe", id: A, body: { name: "Roe's phở" } });
    expect(saveQueue.all()).toHaveLength(1);

    // Madison signs in on the same phone.
    await saveQueue.detach();
    await saveQueue.attach(2);
    expect(saveQueue.all()).toEqual([]);
    saveQueue.add({ type: "createRecipe", id: B, body: { name: "Madison's chè" } });
    await saveQueue.flush();
    expect(sent.every((line) => !line.includes("Roe's"))).toBe(true);
    expect(sent.some((line) => line.includes("Madison's"))).toBe(true);

    // Roe signs back in: their change is still waiting, Madison's is not mixed in.
    sent.length = 0;
    await saveQueue.detach();
    await saveQueue.attach(1);
    expect(saveQueue.all().map((op) => op.id)).toEqual([A]);
    await saveQueue.flush();
    expect(sent.every((line) => !line.includes("Madison's"))).toBe(true);
    await saveQueue.detach();
  });

  it("ignores edits while nobody is signed in", async () => {
    await saveQueue.detach();
    saveQueue.add({ type: "patchRecipe", id: A, body: { name: "x" } });
    expect(saveQueue.all()).toEqual([]);
    expect(await saveQueue.flush()).toBe(true);
  });
});
