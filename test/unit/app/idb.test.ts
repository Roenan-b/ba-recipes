import { afterEach, describe, expect, it, vi } from "vitest";

/** An IndexedDB that never answers, as Safari sometimes does. */
function stuckIndexedDB(stuckAt: "open" | "transaction") {
  const request = () => ({}) as Record<string, unknown>;
  const db = {
    transaction: () => {
      const tx: Record<string, unknown> = {
        objectStore: () => ({ get: request, put: request, delete: request }),
      };
      return tx;
    },
  };
  return {
    open: () => {
      const req: Record<string, unknown> = { result: db };
      if (stuckAt === "transaction") queueMicrotask(() => (req.onsuccess as () => void)());
      return req;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("browser storage when IndexedDB never answers", () => {
  for (const stuckAt of ["open", "transaction"] as const) {
    it(`gives up after a few seconds and keeps working from memory (stuck at ${stuckAt})`, async () => {
      vi.useFakeTimers();
      vi.stubGlobal("indexedDB", stuckIndexedDB(stuckAt));
      vi.stubGlobal("IDBKeyRange", { bound: () => null });
      const { idbClearPrefix, idbGet, idbSet, IDB_TIMEOUT_MS } = await import("../../../src/app/idb");

      const write = idbSet("a:1", "kept");
      await vi.advanceTimersByTimeAsync(IDB_TIMEOUT_MS * 2 + 10);
      await expect(write).resolves.toBeUndefined();

      const read = idbGet<string>("a:1");
      await vi.advanceTimersByTimeAsync(IDB_TIMEOUT_MS + 10);
      await expect(read).resolves.toBe("kept");

      const clear = idbClearPrefix("a:");
      await vi.advanceTimersByTimeAsync(IDB_TIMEOUT_MS + 10);
      await expect(clear).resolves.toBeUndefined();
      const after = idbGet<string>("a:1");
      await vi.advanceTimersByTimeAsync(IDB_TIMEOUT_MS + 10);
      await expect(after).resolves.toBeUndefined();
    });
  }
});
