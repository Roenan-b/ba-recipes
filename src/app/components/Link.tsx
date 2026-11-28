import type { ReactNode } from "react";
import { navigate, pathFor, type Route } from "../router";

/** In-app link: a real <a href> (so long-press and new tab work) that navigates without a reload. */
export function Link({ to, className, children }: { to: Route; className?: string; children: ReactNode }) {
  return (
    <a
      href={pathFor(to)}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
