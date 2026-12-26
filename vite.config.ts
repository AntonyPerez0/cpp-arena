import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { contentChunks } from "./scripts/vite-content-chunks.mjs";
import { sitePolicy, withPolicy } from "./scripts/csp.mjs";

// browsercc's Emscripten glue references its .wasm via new URL(..., import.meta.url),
// which makes Vite copy 65 MB of wasm into /assets. We load the toolchain
// ourselves (public/toolchain, cached), so strip that reference.
function skipBrowserccWasm(): Plugin {
  return {
    name: "skip-browsercc-wasm",
    enforce: "pre",
    transform(code, id) {
      if (!/browsercc[\\/]dist[\\/](clang|lld)\.js$/.test(id)) return null;
      return code.replace(/new URL\("(clang|lld)\.wasm",import\.meta\.url\)\.href/g, '"$1.wasm"');
    },
  };
}

// Cloudflare Web Analytics: privacy-friendly visit counts with no cookies. Only
// added when CF_BEACON_TOKEN is set (the deploy workflow reads it from a
// repository variable), so local builds and forks send nothing. Setting it makes "no analytics" on the
// Terms and privacy page (src/pages/terms.md) untrue: change that text first.
function cloudflareAnalytics(): Plugin {
  const token = process.env.CF_BEACON_TOKEN?.trim();
  return {
    name: "cloudflare-analytics",
    transformIndexHtml(html) {
      if (!token) return html;
      if (!/^[0-9a-f]{32}$/i.test(token)) throw new Error("CF_BEACON_TOKEN should be the 32-character token from Cloudflare Web Analytics");
      const tag = `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}","spa":true}'></script>`;
      return html.replace("</head>", `  ${tag}\n  </head>`);
    },
  };
}

// Fetch the body font (src/styles.css) with the page instead of when text first needs it, so
// text doesn't reflow once it arrives. Every pre-rendered page gets the tag too. The code font
// is left to load on demand: preloading it too competes with the app's own code for bandwidth.
function preloadFonts(): Plugin {
  return {
    name: "preload-fonts",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        const base = process.env.BASE_PATH ?? "/";
        return Object.keys(ctx.bundle)
          .filter((f) => /^assets\/inter-.*\.woff2$/.test(f))
          .map((f) => ({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", href: base + f, crossorigin: "" }, injectTo: "head" as const }));
      },
    },
  };
}

// Puts the Content-Security-Policy (scripts/csp.mjs) in index.html, and so in every pre-rendered page.
// Last of the plugins, so it sees the finished page. Not on the dev server, whose pages have scripts of its own.
function contentSecurityPolicy(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (html) => withPolicy(html, sitePolicy(html, { analytics: !!process.env.CF_BEACON_TOKEN?.trim() })),
    },
  };
}

// Pages live at real paths (/learn/c-hello/1) so search engines can index each
// one, which needs an absolute base. The site is served from the root of its own
// domain; CI sets BASE_PATH to /<repo>/ when publishing to a github.io project page.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), contentChunks(fileURLToPath(new URL(".", import.meta.url))), skipBrowserccWasm(), cloudflareAnalytics(), preloadFonts(), contentSecurityPolicy()],
  worker: { format: "es", plugins: () => [skipBrowserccWasm()] },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        // Pages, the editor (CodeMirror) and the course content load on demand (src/App.tsx,
        // src/components/CodeEditor.tsx, scripts/vite-content-chunks.mjs). These groups keep
        // what every page shares in stable chunks: React and the router change rarely, so they
        // stay cached across deploys; the icons would otherwise be dozens of tiny files.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: "icons", test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ["browsercc"],
  },
});
