// Every site page's address ends in a slash (/learn/, /learn/c-hello/your-first-program/):
// that's how GitHub Pages serves a page's folder, and what the canonical links and the
// sitemap use. A link without it costs a 301 redirect, so every internal link goes through
// `withSlash`. Shared by the app (src/lib/router.tsx) and the pre-renderer (scripts/prerender.mjs).

// Files at the site root whose names have no extension.
const FILES = new Set(["CNAME", "LICENSE"]);

/**
 * Adds the trailing slash to a site page's path, keeping any ?query and #hash:
 * "/learn/x?y=1#z" -> "/learn/x/?y=1#z". Left alone: outside links (https:, mailto:, //host),
 * same-page links ("#main", "?q"), relative paths, and files ("/sitemap.xml", "/icon.png", "/CNAME").
 * @param {string} href
 * @returns {string}
 */
export function withSlash(href) {
  if (typeof href !== "string" || !href.startsWith("/") || href.startsWith("//")) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut);
  const rest = cut < 0 ? "" : href.slice(cut);
  if (path.endsWith("/")) return href;
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (last.includes(".") || FILES.has(last)) return href;
  return path + "/" + rest;
}
