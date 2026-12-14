/**
 * Demo build only: vite.config.ts points this name at src/worker/index.ts,
 * so the demo runs the real Worker in the browser. The Worker is typed for
 * Cloudflare, not the browser, so the page sees only this small surface.
 */
declare module "virtual:demo-worker" {
  export function handleApi(
    request: Request,
    env: { DB: unknown; ASSETS: unknown; PASSPHRASE: string },
  ): Promise<{ response: Response; routeName: string }>;
}
