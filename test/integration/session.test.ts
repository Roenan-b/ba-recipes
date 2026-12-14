import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handleApi } from "../../src/worker/index";
import { buildRequest, call, callJson, cookieFrom, freshIp, PASSPHRASE, signIn } from "./helpers";

describe("POST /api/session (sign in)", () => {
  it("accepts the passphrase and sets a hardened session cookie (SEC-3)", async () => {
    const res = await call("/api/session", { method: "POST", body: { passphrase: PASSPHRASE }, ip: freshIp() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ signed_in: true, user: { id: 1, name: "Roe", is_owner: true } });
    const header = res.headers.get("Set-Cookie") ?? "";
    expect(header).toMatch(/^__Host-session=[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{22};/);
    for (const attr of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=31536000"]) {
      expect(header).toContain(attr);
    }
  });

  it("stores only a SHA-256 hash of the token", async () => {
    const cookie = await signIn();
    const token = cookie.split("=")[1]?.split(".")[0] ?? "";
    const rows = await env.DB.prepare("SELECT token_hash FROM sessions").all<{ token_hash: string }>();
    expect(rows.results.length).toBeGreaterThan(0);
    for (const row of rows.results) {
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.token_hash).not.toContain(token);
    }
  });

  it("tolerates spaces around the passphrase", async () => {
    const res = await call("/api/session", { method: "POST", body: { passphrase: `  ${PASSPHRASE} ` }, ip: freshIp() });
    expect(res.status).toBe(200);
  });

  it("rejects a wrong passphrase with a plain error code", async () => {
    const { status, body } = await callJson("/api/session", {
      method: "POST",
      body: { passphrase: "not the right words at all" },
      ip: freshIp(),
    });
    expect(status).toBe(401);
    expect(body.error).toBe("wrong_passphrase");
  });

  it("rejects a missing or non-text passphrase", async () => {
    for (const body of [{}, { passphrase: 12 }, { passphrase: "" }]) {
      const res = await call("/api/session", { method: "POST", body, ip: freshIp() });
      expect(res.status).toBe(400);
    }
  });

  it("T-12: locks a client out after 5 failures in 15 minutes, even for the right passphrase", async () => {
    const ip = freshIp();
    for (let i = 1; i <= 5; i++) {
      const { status, body } = await callJson("/api/session", { method: "POST", body: { passphrase: `wrong ${i}` }, ip });
      expect(status).toBe(401);
      expect(body.locked).toBe(i === 5);
    }
    const sixth = await callJson<{ error: string; retry_after: number }>("/api/session", {
      method: "POST",
      body: { passphrase: PASSPHRASE },
      ip,
    });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error).toBe("locked_out");
    expect(sixth.body.retry_after).toBeGreaterThan(14 * 60);
    expect(sixth.body.retry_after).toBeLessThanOrEqual(15 * 60);
    expect(Number(sixth.res.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Another client is not affected.
    const other = await call("/api/session", { method: "POST", body: { passphrase: PASSPHRASE }, ip: freshIp() });
    expect(other.status).toBe(200);
  });

  it("lets a client back in once the 15-minute lockout has passed", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      await call("/api/session", { method: "POST", body: { passphrase: "wrong words here" }, ip });
    }
    // Age the recorded failures by 16 minutes.
    await env.DB.prepare("UPDATE login_attempts SET attempted_at = attempted_at - ?").bind(16 * 60 * 1000).run();
    const res = await call("/api/session", { method: "POST", body: { passphrase: PASSPHRASE }, ip });
    expect(res.status).toBe(200);
  });

  it("stores client IPs only as keyed hashes", async () => {
    const ip = "203.0.113.77";
    await call("/api/session", { method: "POST", body: { passphrase: "nope nope nope" }, ip });
    const rows = await env.DB.prepare("SELECT ip_hash FROM login_attempts").all<{ ip_hash: string }>();
    expect(rows.results.length).toBeGreaterThan(0);
    for (const row of rows.results) {
      expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.ip_hash).not.toContain("203.0.113.77");
    }
  });

  it("returns 503 not_configured when no passphrase secret is set", async () => {
    const { response } = await handleApi(
      buildRequest("/api/session", { method: "POST", body: { passphrase: "anything at all here" } }),
      { ...env, PASSPHRASE: undefined },
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "not_configured" });
  });
});

describe("GET and DELETE /api/session", () => {
  it("reports a signed-in session", async () => {
    const cookie = await signIn();
    const { status, body } = await callJson("/api/session", { cookie });
    expect(status).toBe(200);
    expect(body).toEqual({ signed_in: true, user: { id: 1, name: "Roe", is_owner: true } });
  });

  it("signs out this device only", async () => {
    const a = await signIn();
    const b = await signIn();
    const out = await call("/api/session", { method: "DELETE", cookie: a });
    expect(out.status).toBe(204);
    expect(out.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect((await call("/api/session", { cookie: a })).status).toBe(401);
    expect((await call("/api/session", { cookie: b })).status).toBe(200);
  });

  it("rejects an expired session", async () => {
    const cookie = await signIn();
    await env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(Date.now() - 1000).run();
    expect((await call("/api/session", { cookie })).status).toBe(401);
  });

  it("slides the 365-day expiry forward at most once a day", async () => {
    const cookie = await signIn();
    const fresh = await call("/api/session", { cookie });
    expect(fresh.headers.get("Set-Cookie")).toBeNull();

    const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ?").bind(twoDaysAgo, Date.now() + 1000).run();
    const refreshed = await call("/api/session", { cookie });
    expect(refreshed.status).toBe(200);
    expect(cookieFrom(refreshed)).toBe(cookie);
    expect(refreshed.headers.get("Set-Cookie")).toContain("Max-Age=31536000");
    const row = await env.DB.prepare("SELECT MAX(expires_at) AS e FROM sessions").first<{ e: number }>();
    expect(row?.e ?? 0).toBeGreaterThan(Date.now() + 364 * 24 * 60 * 60 * 1000);
  });

  it("signs every device out when the passphrase is rotated", async () => {
    const cookie = await signIn();
    const { response } = await handleApi(buildRequest("/api/session", { cookie }), {
      ...env,
      PASSPHRASE: "a completely different set of words",
    });
    expect(response.status).toBe(401);
  });
});
