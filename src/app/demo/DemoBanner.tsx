import { useState } from "react";
import { DEMO_PASSPHRASE, DEMO_PERSON, openAsMadison, startOver } from "./demo";
import "./demo.css";

/** Always on screen in the demo build, so nobody mistakes it for the real app. */
export function DemoBanner() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    action().catch(() => {
      setBusy(false);
      setProblem("That did not work. Try again, or tap Start over.");
    });
  }

  return (
    <aside className="demo-banner" aria-label="Demo version">
      <p>
        <strong>Demo version.</strong> Recipes stay in this browser only. Owner passphrase:{" "}
        <code>{DEMO_PASSPHRASE}</code>
      </p>
      <div className="demo-banner__actions">
        <button type="button" disabled={busy} onClick={() => run(openAsMadison)}>
          Open as {DEMO_PERSON}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Delete everything in this demo and start again?")) run(startOver);
          }}
        >
          Start over
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </aside>
  );
}
