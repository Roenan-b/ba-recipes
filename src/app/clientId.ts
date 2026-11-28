/** A random id for this browser, sent as X-Client-Id so the server can tell devices apart. */
const KEY = "ba-recipes:client-id";

let cached: string | null = null;

export function clientId(): string {
  if (cached) return cached;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return (cached = stored);
    const fresh = crypto.randomUUID();
    localStorage.setItem(KEY, fresh);
    return (cached = fresh);
  } catch {
    return (cached = crypto.randomUUID());
  }
}
