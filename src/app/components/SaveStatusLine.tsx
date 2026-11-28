import { useSaveStatus } from "../hooks";

const MESSAGES: Record<string, string> = {
  idle: "",
  saving: "Saving...",
  saved: "Saved",
  offline: "Offline, will save when connected",
  quota: "Saving is paused until tomorrow. Your changes are kept on this device.",
  signed_out: "Sign in again to keep saving. Your changes are kept on this device.",
  skipped: "Saved, except one change to a recipe that is no longer here",
};

/** The status line under each entry step (FR-5). */
export function SaveStatusLine({ notice }: { notice?: string | null }) {
  const status = useSaveStatus();
  const text = notice ?? MESSAGES[status] ?? "";
  const tone = notice ? "notice" : status === "offline" || status === "quota" || status === "signed_out" ? "warn" : "ok";
  return (
    <p className={`save-status save-status--${tone}`} role="status" aria-live="polite">
      {text}
    </p>
  );
}
