/**
 * Runtime side of the autosave queue: debounce, persistence in IndexedDB,
 * sequential sending, retry with backoff, and the status line state.
 *
 * The queue belongs to one person at a time. Changes are stored under that
 * person's id, and the queue is detached before any sign-in, so one person's
 * unsent changes are never sent while another person is signed in.
 */
import { ApiError, request } from "./api";
import { idbGet, idbSet } from "./idb";
import { type Op, backoffMs, enqueue, pendingFor, toRequest } from "./queueCore";

export type SaveStatus = "idle" | "saving" | "saved" | "offline" | "quota" | "signed_out" | "skipped";

/** SRS 5.2: wait 800 ms after the last keystroke before sending. */
export const DEBOUNCE_MS = 800;
const QUOTA_RETRY_MS = 10 * 60 * 1000;
/** Where the first version of the app kept its queue, before there were accounts. */
const LEGACY_KEY = "save-queue";
const OWNER_ID = 1;

function storageKey(userId: number): string {
  return `save-queue:${userId}`;
}

type Listener = (status: SaveStatus) => void;

class SaveQueue {
  private ops: Op[] = [];
  /** The op currently being sent. Kept out of `ops` so new edits are not merged into a request already on its way. */
  private inFlight: Op | null = null;
  private status: SaveStatus = "idle";
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private failures = 0;
  private loaded: Promise<void>;
  private serverTimes = new Map<string, number>();
  private owner: number | null = null;

  constructor() {
    this.loaded = Promise.resolve();
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => this.schedule(0));
      // Last chance to send when the tab is hidden or closed.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") this.schedule(0);
      });
    }
  }

  get current(): SaveStatus {
    return this.status;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: SaveStatus): void {
    this.status = status;
    this.listeners.forEach((l) => l(status));
  }

  add(op: Op): void {
    // Screens that save only show while someone is signed in.
    if (this.owner === null) return;
    this.ops = enqueue(this.ops, op);
    this.persist();
    if (this.status !== "offline" && this.status !== "quota" && this.status !== "signed_out") {
      this.setStatus("saving");
    }
    this.schedule(DEBOUNCE_MS);
  }

  private snapshot(): Op[] {
    return this.inFlight ? [this.inFlight, ...this.ops] : [...this.ops];
  }

  private persist(): void {
    if (this.owner !== null) void idbSet(storageKey(this.owner), this.snapshot());
  }

  /** Loads the unsent changes kept on this device for the person who just signed in. */
  attach(userId: number): Promise<void> {
    if (this.owner === userId) return this.loaded;
    this.loaded = this.loaded.then(async () => {
      await this.detachNow();
      this.owner = userId;
      let stored = await idbGet<Op[]>(storageKey(userId));
      if (userId === OWNER_ID && (!Array.isArray(stored) || stored.length === 0)) {
        // Before accounts, every recipe belonged to the household, and the
        // update gave them all to the owner.
        const legacy = await idbGet<Op[]>(LEGACY_KEY);
        if (Array.isArray(legacy) && legacy.length > 0) stored = legacy;
        await idbSet(LEGACY_KEY, undefined);
      }
      this.ops = Array.isArray(stored) ? stored : [];
      this.persist();
      this.setStatus("idle");
      if (this.ops.length > 0) this.schedule(0);
    });
    return this.loaded;
  }

  /**
   * Stops sending and lets go of the current person's changes (they stay
   * stored under that person). Call before any sign-in, because a sign-in
   * changes whose session the requests go out under.
   */
  detach(): Promise<void> {
    this.loaded = this.loaded.then(() => this.detachNow());
    return this.loaded;
  }

  private async detachNow(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.flushing) await this.flushing;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.persist();
    this.owner = null;
    this.ops = [];
    this.inFlight = null;
    this.failures = 0;
    this.serverTimes.clear();
    this.setStatus("idle");
  }

  pending(recipeId: string): Op[] {
    return pendingFor(this.snapshot(), recipeId);
  }

  all(): Op[] {
    return this.snapshot();
  }

  /** Latest server timestamp returned for a recipe by one of this device's own saves. */
  lastServerTime(recipeId: string): number | undefined {
    return this.serverTimes.get(recipeId);
  }

  private schedule(delay: number): void {
    if (this.owner === null) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  /** Sends everything now. Resolves when the queue is empty or a send failed. */
  async flush(): Promise<boolean> {
    await this.loaded;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.flushing) {
      this.flushing = this.drain().finally(() => {
        this.flushing = null;
      });
    }
    await this.flushing;
    return this.ops.length === 0;
  }

  private async drain(): Promise<void> {
    let skipped = false;
    const owner = this.owner;
    while (this.ops.length > 0 && owner !== null && this.owner === owner) {
      const op = this.ops[0] as Op;
      this.ops = this.ops.slice(1);
      this.inFlight = op;
      this.setStatus("saving");
      const { method, path, body } = toRequest(op);
      try {
        const result = await request<{ updated_at?: number; recipe?: { updated_at: number } }>(method, path, body);
        const recipeId = op.type === "createRecipe" || op.type === "patchRecipe" ? op.id : op.recipeId;
        const time = result?.updated_at ?? result?.recipe?.updated_at;
        if (typeof time === "number") this.serverTimes.set(recipeId, time);
        this.inFlight = null;
        this.failures = 0;
        this.persist();
      } catch (err) {
        this.inFlight = null;
        const kind = err instanceof ApiError ? err.kind : "retry";
        if (kind === "rejected") {
          // The server will never accept this change (for example the recipe
          // was deleted on another device). Drop it so the rest can save.
          skipped = true;
          this.persist();
          continue;
        }
        // Put it back at the front; anything typed meanwhile stays behind it.
        this.ops = [op, ...this.ops];
        this.persist();
        if (kind === "signed_out") {
          this.setStatus("signed_out");
          return;
        }
        if (kind === "quota") {
          this.setStatus("quota");
          this.schedule(QUOTA_RETRY_MS);
          return;
        }
        this.setStatus("offline");
        this.schedule(backoffMs(this.failures));
        this.failures += 1;
        return;
      }
    }
    this.setStatus(skipped ? "skipped" : "saved");
  }

  /** Called after signing in again, so changes made while signed out are sent. */
  resume(): void {
    this.failures = 0;
    this.schedule(0);
  }
}

export const saveQueue = new SaveQueue();
