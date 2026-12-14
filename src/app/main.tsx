import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

async function start(): Promise<void> {
  // The GitHub Pages demo (`npm run build:demo`) answers /api requests inside
  // the page. In the real app this branch is removed at build time.
  let Banner: ComponentType | null = null;
  if (import.meta.env.MODE === "demo") {
    const [{ installDemo }, { DemoBanner }] = await Promise.all([
      import("./demo/demo"),
      import("./demo/DemoBanner"),
    ]);
    try {
      await installDemo();
    } catch {
      document.body.textContent = "The demo could not start in this browser. Try another browser, or reload.";
      return;
    }
    Banner = DemoBanner;
  }

  const root = document.getElementById("root");
  if (root) {
    createRoot(root).render(
      <StrictMode>
        {Banner && <Banner />}
        <App />
      </StrictMode>,
    );
  }

  // Installable app with a cached shell (UX-10). Only in the built app, so
  // local development always loads fresh files. Not in the demo, which is
  // served from a folder of a shared site.
  if (import.meta.env.PROD && import.meta.env.MODE !== "demo" && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      void navigator.serviceWorker.register("/sw.js");
    });
  }
}

void start();
