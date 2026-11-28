import { useEffect, useSyncExternalStore } from "react";

interface ToastState {
  id: number;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

let current: ToastState | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

export function showToast(text: string, action?: { label: string; run: () => void }): void {
  current = { id: nextId++, text, actionLabel: action?.label, onAction: action?.run };
  listeners.forEach((l) => l());
}

function dismiss(id: number): void {
  if (current?.id === id) {
    current = null;
    listeners.forEach((l) => l());
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Bottom-of-screen message with an optional Undo button (UX-7). */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => dismiss(toast.id), toast.onAction ? 10_000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{toast.text}</span>
      {toast.onAction && (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            toast.onAction?.();
            dismiss(toast.id);
          }}
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
