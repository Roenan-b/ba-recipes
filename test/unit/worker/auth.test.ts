import { describe, expect, it } from "vitest";

/** Fails the test when a value that must exist is missing. */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}
import { hashIp, issueToken, passphraseMatches, readCookie, verifyCookieValue } from "../../../src/worker/auth";
import { base64url, constantTimeEqual, fromBase64url } from "../../../src/worker/crypto";

const SECRET = "correct horse battery staple";

describe("session cookies (SEC-2, SEC-3)", () => {
  it("issues a cookie that verifies to the stored token hash", async () => {
    const { cookieValue, tokenHash } = await issueToken(SECRET);
    expect(await verifyCookieValue(SECRET, cookieValue)).toBe(tokenHash);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects cookies signed with another passphrase (rotation signs everyone out)", async () => {
    const { cookieValue } = await issueToken(SECRET);
    expect(await verifyCookieValue("a different family passphrase", cookieValue)).toBeNull();
  });

  it("rejects tampered and malformed cookies", async () => {
    const { cookieValue } = await issueToken(SECRET);
    const [token, mac] = cookieValue.split(".") as [string, string];
    const flipped = must(fromBase64url(token));
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(await verifyCookieValue(SECRET, `${base64url(flipped)}.${mac}`)).toBeNull();
    for (const bad of ["", "abc", `${token}.`, `${token}.${mac}.x`, "%%%.%%%"]) {
      expect(await verifyCookieValue(SECRET, bad)).toBeNull();
    }
  });

  it("compares passphrases exactly", async () => {
    expect(await passphraseMatches(SECRET, SECRET)).toBe(true);
    expect(await passphraseMatches(`${SECRET} `, SECRET)).toBe(false);
    expect(await passphraseMatches("", SECRET)).toBe(false);
  });

  it("hashes IPs so they are not stored in the clear", async () => {
    const hash = await hashIp(SECRET, "203.0.113.9");
    expect(hash).not.toContain("203");
    expect(hash).toBe(await hashIp(SECRET, "203.0.113.9"));
  });

  it("reads one cookie from a header with several", () => {
    const request = new Request("https://x.test", { headers: { Cookie: "a=1; __Host-session=abc.def; b=2" } });
    expect(readCookie(request, "__Host-session")).toBe("abc.def");
    expect(readCookie(request, "missing")).toBeNull();
  });

  it("constantTimeEqual checks length and content", () => {
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});
