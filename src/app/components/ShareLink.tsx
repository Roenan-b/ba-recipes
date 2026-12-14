import { useState } from "react";
import { APP_TITLE } from "../../shared/config";
import type { SignInLink } from "../../shared/types";
import { appPath } from "../router";

export function linkAddress(link: SignInLink): string {
  return `${window.location.origin}${appPath("/welcome")}#${link.token}`;
}

function expiryText(expiresAt: number): string {
  const day = new Date(expiresAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return `It works once and stops working after ${day}.`;
}

/** Shows a new sign-in link with Copy and Share buttons. */
export function ShareLink({ link, forName }: { link: SignInLink; forName: string }) {
  const [copied, setCopied] = useState(false);
  const address = linkAddress(link);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      // Clipboard blocked: the address is selectable in the box.
      setCopied(false);
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: APP_TITLE, text: `Your sign-in link for ${APP_TITLE}:`, url: address });
    } catch {
      // Closed the share sheet, or sharing is not allowed here.
    }
  };

  return (
    <div className="share-link" role="group" aria-label={`Sign-in link for ${forName}`}>
      <label className="field">
        <span className="field__label field__label--small">Sign-in link for {forName}</span>
        <input type="text" readOnly value={address} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className="share-link__actions">
        <button type="button" className="button button--primary" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy link"}
        </button>
        {canShare && (
          <button type="button" className="button button--secondary" onClick={() => void share()}>
            Share...
          </button>
        )}
      </div>
      <p className="hint">
        {expiryText(link.expires_at)} Anyone who opens it can sign in as {forName}, so send it only to {forName}.
      </p>
    </div>
  );
}
