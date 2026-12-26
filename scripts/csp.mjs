// The Content-Security-Policy meta tag of every built page: vite.config.ts puts it in index.html
// (the template of all pre-rendered pages) and scripts/prerender.mjs in the forwarding pages.
// A meta tag, because GitHub Pages sets no headers.
import { createHash } from "node:crypto";

/** The hashes that allow a page's own inline scripts. Data blocks (JSON-LD) aren't scripts and need none. */
export const inlineHashes = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);

/**
 * What the site's pages may load and contact: this site, and GitHub for progress sync
 * (src/lib/sync.ts). So a script that got into a page some other way (from a shared program, or
 * added by a CDN) doesn't run, and nothing can be sent anywhere else.
 */
export function sitePolicy(html, { analytics = false } = {}) {
  // Analytics (vite.config.ts, only with CF_BEACON_TOKEN set) needs Cloudflare's script and the host
  // it reports to. The Terms and privacy page (src/pages/terms.md) says the site has no analytics:
  // whoever sets the token must change that text too.
  const beacon = analytics ? { script: ["https://static.cloudflareinsights.com"], connect: ["https://cloudflareinsights.com"] } : { script: [], connect: [] };
  return [
    "default-src 'self'",
    // 'wasm-unsafe-eval' allows compiling WebAssembly, not running text as JavaScript.
    ["script-src 'self' 'wasm-unsafe-eval'", ...inlineHashes(html), ...beacon.script].join(" "),
    // React's style attributes and the code editor's style sheet are inline.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self'",
    ["connect-src 'self' https://api.github.com https://gist.githubusercontent.com", ...beacon.connect].join(" "),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/** For a page that only forwards to another one: its own inline script and nothing else. */
export const forwardPolicy = (html) => ["default-src 'none'", ["script-src", ...inlineHashes(html)].join(" "), "base-uri 'none'", "form-action 'none'"].join("; ");

/** Puts the policy right after the charset tag, so that it applies to everything after it. */
export function withPolicy(html, policy) {
  const charset = /<meta charset="utf-8"( \/)?>/i;
  if (!charset.test(html)) throw new Error("content-security-policy: a page has no charset tag to put the policy after");
  return html.replace(charset, (tag) => `${tag}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
}
