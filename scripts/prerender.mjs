// Writes a real HTML page for every route into dist/ (after `vite build`), so
// search engines and link previews see each lesson with its own title,
// description and text. The React app replaces the pre-rendered content when
// it starts. Also writes sitemap.xml, robots.txt and 404.html.
//
// Env: SITE_URL (default https://cpparena.com), BASE_PATH (default /).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { marked } from "marked";
import { loadContent } from "./load-content.mjs";
import { withSlash } from "../src/lib/trailing-slash.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIST = path.join(ROOT, "dist");
// Host names are case-insensitive, but canonical links should match exactly what
// GitHub Pages serves (a lowercase host), even when the owner name has capitals.
const siteUrl = new URL(process.env.SITE_URL ?? "https://cpparena.com");
const SITE = `${siteUrl.protocol}//${siteUrl.host.toLowerCase()}${siteUrl.pathname}`.replace(/\/$/, "");
const BASE = process.env.BASE_PATH ?? "/";
const NAME = "C/C++ Arena";
// The logo, as in src/components/Brand.tsx, so the page looks the same before the app starts.
const BRAND_MARK = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="bm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5C6BC0"/><stop offset="0.55" stop-color="#3F75B8"/><stop offset="1" stop-color="#00599C"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#bm)"/><rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" stroke-opacity="0.25"/><path d="M17.6 10.1a7.2 7.2 0 1 0 0 11.8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M23.4 12.6v6.8M20 16h6.8" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
const content = loadContent();
const template = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
const today = new Date().toISOString().slice(0, 10);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A site page's address, ending in a slash like its canonical link (/learn/, not /learn, which redirects). */
const link = (p) => withSlash(BASE + p.replace(/^\//, ""));
/** Gives links to site pages in generated HTML (Markdown text) their trailing slash. */
const slashLinks = (html) => html.replace(/<a href="(\/[^"]*)"/g, (_, href) => `<a href="${withSlash(href)}"`);
const md = (s) => marked.parse(s, { async: false });
/** Markdown whose shallowest heading becomes <h{top}>, so the page outline has no gaps. */
function mdAt(s, top) {
  const html = md(s);
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  if (levels.length === 0) return html;
  const shift = top - Math.min(...levels);
  return html.replace(/<(\/?)h([1-6])([\s>])/g, (_, slash, n, after) => `<${slash}h${Math.min(6, Math.max(1, Number(n) + shift))}${after}`);
}
/** Plain-text summary of Markdown, cut at a word boundary. */
function summary(text, max = 155) {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*|__|\*|_|#+ /g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

const stepPath = (m, s) => `/learn/${m.id}/${s.slug}`;
const firstStepPath = (id) => {
  const m = content.modules.find((x) => x.id === id);
  return m ? stepPath(m, m.steps[0]) : "/learn";
};
const moduleCount = content.modules.length;
const stepCount = content.modules.reduce((n, m) => n + m.steps.length, 0);

const pages = [];
/** The canonical address of a route (always with its trailing slash). */
const pageUrl = (route) => (route === "/" ? SITE + "/" : `${SITE}${route}/`);
/** BreadcrumbList structured data: Home, then each [name, route]; the last one is the page itself. */
const breadcrumbs = (...trail) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [["Home", "/"], ...trail].map(([name, route], i) => ({ "@type": "ListItem", position: i + 1, name, item: pageUrl(route) })),
});
function page(route, { title, description, body, index = true, type = "website", jsonld = null }) {
  pages.push({ route, title, description, body, index, type, jsonld });
}

// ---------------------------------------------------------------- pages
const courseLd = {
  "@context": "https://schema.org",
  "@type": "Course",
  name: "Learn C and C++: from zero to professional",
  description: `A free interactive course with ${moduleCount} modules and ${stepCount} exercises compiled by a real C/C++ compiler in the browser, plus projects and a professional track.`,
  url: SITE + "/",
  isAccessibleForFree: true,
  inLanguage: "en",
  educationalLevel: "Beginner to advanced",
  teaches: ["C programming", "C++ programming", "Pointers and memory management", "Data structures and algorithms", "Modern C++20", "CMake, debugging and testing"],
  provider: { "@type": "Organization", name: NAME, url: SITE + "/" },
  hasCourseInstance: { "@type": "CourseInstance", courseMode: "online", courseWorkload: "PT120H" },
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD", category: "Free" },
};

page("/", {
  title: `${NAME}: learn C and C++ with a real compiler in your browser`,
  description: `Free interactive C and C++ course: ${stepCount} exercises compiled by real Clang in your browser, from printf to C++20, data structures, projects and a professional track.`,
  jsonld: [courseLd, { "@context": "https://schema.org", "@type": "WebSite", name: NAME, url: SITE + "/" }],
  body: `<h1>Learn C and C++ by writing real code</h1>
<p>Every exercise you write is compiled by a real Clang compiler running inside your browser. Work through ${moduleCount} modules from <code>printf</code> to C++20, drill the fundamentals in endless Deathmatch reps, ship projects milestone by milestone, and finish with a professional track on a real machine.</p>
<ul>
<li><a href="${link("/learn")}">Learn: ${moduleCount} modules, ${stepCount} steps</a></li>
<li><a href="${link("/deathmatch")}">Deathmatch: ${content.drills.length} drills</a></li>
<li><a href="${link("/projects")}">Projects: ${content.projects.length} multi-milestone builds</a></li>
<li><a href="${link("/pro")}">Pro Track: ${content.pro.length} projects graded by GitHub Actions</a></li>
<li><a href="${link("/topics")}">C and C++ topics explained</a></li>
<li><a href="${link("/visualize")}">Watch code run: memory visualizations</a></li>
<li><a href="${link("/daily")}">Daily challenge</a></li>
<li><a href="${link("/placement")}">Placement quiz</a></li>
</ul>`,
});

const phases = [];
for (const m of content.modules) {
  let ph = phases.find((p) => p.name === m.phase);
  if (!ph) phases.push((ph = { name: m.phase, modules: [] }));
  ph.modules.push(m);
}
page("/learn", {
  title: `All C and C++ lessons (${moduleCount} modules) | ${NAME}`,
  description: `The full curriculum: ${moduleCount} modules and ${stepCount} interactive steps covering C, C++, the standard library, modern C++, data structures and algorithms.`,
  // The intro paragraph is the app's (src/pages/Learn.tsx), with its classes: it's the page's largest
  // text, so with it here the app's render doesn't paint a larger element (a later LCP).
  body:
    `<div class="learn"><div class="page-head"><h1>Learn</h1><p class="muted">C first, because it makes memory and pointers concrete. Then C++, where RAII and the standard library solve the problems you felt in C.</p></div></div>` +
    phases
      .map(
        (ph) =>
          `<h2>${esc(ph.name)}</h2><ul>` +
          ph.modules.map((m) => `<li><a href="${link(stepPath(m, m.steps[0]))}">${esc(m.title)}</a>: ${esc(m.summary)}</li>`).join("") +
          `</ul>`,
      )
      .join(""),
});

for (const m of content.modules) {
  m.steps.forEach((s, i) => {
    const prev = i > 0 ? `<a href="${link(stepPath(m, m.steps[i - 1]))}">Previous: ${esc(m.steps[i - 1].title)}</a>` : "";
    const next = i + 1 < m.steps.length ? `<a href="${link(stepPath(m, m.steps[i + 1]))}">Next: ${esc(m.steps[i + 1].title)}</a>` : "";
    page(stepPath(m, s), {
      title: `${s.title} · ${m.title} (${m.lang === "c" ? "C" : "C++"}) | ${NAME}`,
      description: summary(s.text),
      type: "article",
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "LearningResource",
          name: s.title,
          description: summary(s.text),
          learningResourceType: "Exercise",
          interactivityType: "active",
          isAccessibleForFree: true,
          inLanguage: "en",
          programmingLanguage: m.lang === "c" ? "C" : "C++",
          isPartOf: { "@type": "Course", name: courseLd.name, url: SITE + "/" },
          url: `${SITE}${stepPath(m, s)}/`,
        },
        breadcrumbs(["Learn", "/learn"], [s.title, stepPath(m, s)]),
      ],
      body: `<nav aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › ${esc(m.phase)} › ${esc(m.title)}</nav>
<p>Step ${i + 1} of ${m.steps.length}</p>
<h1>${esc(s.title)}</h1>
${mdAt(s.text, 2)}
<h2>Your task</h2>
${mdAt(s.task ?? "", 3)}
${(s.more ?? []).map((c, k) => `<h3>Challenge ${k + 2}</h3>\n${mdAt(c.task, 4)}`).join("\n")}
<p>${prev} ${next}</p>`,
    });
  });
}

page("/deathmatch", {
  title: `Deathmatch: endless C and C++ drills | ${NAME}`,
  description: `${content.drills.length} quick drills: predict the output, fill the token, spot the bug, will it compile. One life, ranked from Silver I to The Global Elite.`,
  body: `<h1>Deathmatch</h1><p>Endless reps from everything you've unlocked: predict the output, fill the token, spot the bug, will it compile. Every 8th rep is a boss rep you compile for real.</p>`,
});

page("/projects", {
  title: `C and C++ projects for beginners to advanced | ${NAME}`,
  description: `${content.projects.length} projects built milestone by milestone: a calculator, a text adventure, a memory allocator, your own vector<T>, an expression interpreter and more.`,
  body: `<h1>Projects</h1><ul>` + content.projects.map((p) => `<li><a href="${link(`/projects/${p.id}`)}">${esc(p.title)}</a>: ${esc(p.summary)}</li>`).join("") + `</ul>`,
});
for (const p of content.projects) {
  page(`/projects/${p.id}`, {
    title: `${p.title}: a ${p.lang === "c" ? "C" : "C++"} project | ${NAME}`,
    description: summary(p.summary),
    jsonld: breadcrumbs(["Projects", "/projects"], [p.title, `/projects/${p.id}`]),
    body: `<h1>${esc(p.title)}</h1><p>${esc(p.summary)}</p><h2>Milestones</h2><ol>${p.milestones.map((ms) => `<li>${esc(ms.title)}</li>`).join("")}</ol>`,
  });
}

page("/pro", {
  title: `Pro Track: professional C and C++ projects | ${NAME}`,
  description: `${content.pro.length} projects on a real machine with CMake, Git, gdb, sanitizers, GoogleTest, clang-tidy, profiling, threads and sockets, graded by GitHub Actions.`,
  body: `<h1>Pro Track</h1><ul>` + content.pro.map((p) => `<li><a href="${link(`/pro/${p.id}`)}">${esc(p.title)}</a>: ${esc(p.summary)}</li>`).join("") + `</ul>`,
});
for (const p of content.pro) {
  page(`/pro/${p.id}`, {
    title: `${p.title} | Pro Track | ${NAME}`,
    description: summary(p.summary),
    type: "article",
    jsonld: breadcrumbs(["Pro Track", "/pro"], [p.title, `/pro/${p.id}`]),
    body: `<h1>${esc(p.title)}</h1>${md(p.readme.replace(/^# .*\n+/, ""))}`,
  });
}

// ---------------------------------------------------------------- topics, visualizations, quizzes
const topics = content.topics ?? [];
const modById = new Map(content.modules.map((m) => [m.id, m]));
const visuals = fs.existsSync(path.join(ROOT, "src/generated/visuals.json")) ? JSON.parse(fs.readFileSync(path.join(ROOT, "src/generated/visuals.json"), "utf8")) : [];
const visById = new Map(visuals.map((v) => [v.id, v]));
page("/topics", {
  title: `C and C++ topics explained (${topics.length} guides) | ${NAME}`,
  description: "Short, tested explanations of C and C++: pointers, memory, structs, classes, RAII, smart pointers, move semantics, the STL, Big-O and more.",
  body: `<h1>C and C++ topics</h1><ul>` + topics.map((t) => `<li><a href="${link(`/topics/${t.slug}`)}">${esc(t.title)}</a>: ${esc(t.description)}</li>`).join("") + `</ul>`,
});
for (const t of topics) {
  const lang = t.lang === "c" ? "C" : "C++";
  const vis = t.visual ? visById.get(t.visual) : null;
  page(`/topics/${t.slug}`, {
    title: `${t.title} | ${NAME}`,
    description: t.description,
    type: "article",
    jsonld: [
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: t.title,
        description: t.description,
        proficiencyLevel: "Beginner",
        programmingLanguage: lang,
        inLanguage: "en",
        isAccessibleForFree: true,
        url: `${SITE}/topics/${t.slug}/`,
        isPartOf: { "@type": "Course", name: courseLd.name, url: SITE + "/" },
      },
      breadcrumbs(["Topics", "/topics"], [t.title, `/topics/${t.slug}`]),
    ],
    body: `<nav aria-label="Breadcrumb"><a href="${link("/topics")}">Topics</a> › ${lang}</nav>
<h1>${esc(t.title)}</h1>
<p>${esc(t.description)}</p>
${md(t.body)}
<h2>Example</h2>
<pre><code>${esc(t.example)}</code></pre>
<p>${t.native ? "Output (compiled with GCC and run on Linux: the in-browser compiler has no threads):" : "Output:"}</p>
<pre><code>${esc(t.output)}</code></pre>
${vis ? `<p><a href="${link(`/visualize/${vis.id}`)}">Watch it run: ${esc(vis.title)}</a></p>` : ""}
<h2>Practice it</h2><ul>${t.modules.map((m) => `<li><a href="${link(firstStepPath(m))}">Lesson: ${esc(modById.get(m)?.title ?? m)}</a></li>`).join("")}</ul>`,
  });
}

page("/visualize", {
  title: `Watch C and C++ code run: memory visualizations | ${NAME}`,
  description: `${visuals.length} step-by-step visualizations of real programs: the stack, the heap and every pointer drawn as an arrow, recorded with a debugger.`,
  body: `<h1>Watch code run</h1><p>Step through real programs one line at a time and see the stack, the heap and every pointer.</p><ul>` + visuals.map((v) => `<li><a href="${link(`/visualize/${v.id}`)}">${esc(v.title)}</a>: ${esc(v.summary)}</li>`).join("") + `</ul>`,
});
for (const v of visuals) {
  const m = modById.get(v.module);
  page(`/visualize/${v.id}`, {
    title: `${v.title}: step-by-step ${v.lang === "c" ? "C" : "C++"} visualization | ${NAME}`,
    description: summary(v.summary + " " + v.text),
    type: "article",
    jsonld: breadcrumbs(["Watch code run", "/visualize"], [v.title, `/visualize/${v.id}`]),
    body: `<nav aria-label="Breadcrumb"><a href="${link("/visualize")}">Watch code run</a> › ${esc(m?.title ?? "")}</nav>
<h1>${esc(v.title)}</h1>
${md(v.text)}
<pre><code>${esc(v.code)}</code></pre>
<p>Output:</p><pre><code>${esc(v.out)}</code></pre>
${m ? `<p>From the lesson: <a href="${link(stepPath(m, m.steps.find((s) => s.id === v.steps?.[0]) ?? m.steps[0]))}">${esc(m.title)}</a></p>` : ""}`,
  });
}

page("/daily", {
  title: `Daily C and C++ challenge | ${NAME}`,
  description: "One quick C or C++ problem a day, the same for everyone. Keep your streak going.",
  body: `<h1>Daily challenge</h1><p>One quick C or C++ problem a day, the same for everyone. Answer it to keep your streak going.</p>`,
});
page("/placement", {
  title: `C and C++ placement quiz: where should you start? | ${NAME}`,
  description: `${(content.placement ?? []).length} quick questions from printf to smart pointers that show which lessons you can skip.`,
  body: `<h1>Placement quiz</h1><p>Already know some C or C++? Answer ${(content.placement ?? []).length} quick questions to find your starting point and skip what you know.</p>`,
});
page("/playground", {
  title: `Online C and C++ compiler: run code in your browser | ${NAME}`,
  description: "Write, compile and run C and C++ programs in your browser with a real Clang compiler. Free, no sign-up, with input, compiler errors in plain English and share links.",
  body: `<h1>Playground</h1>
<p>Write any C or C++ program and run it here. It's compiled by a real Clang compiler that runs inside your browser, so nothing is uploaded and it keeps working offline once loaded.</p>
<ul>
<li>C17 and C++20, including C++ exceptions.</li>
<li>Give your program input, and see its output, crashes and compiler errors explained in plain English.</li>
<li>Your code is saved in your browser, and Share makes a link that carries it.</li>
</ul>
<p>New to C or C++? <a href="${link("/learn")}">Start the course</a>.</p>`,
});
page("/next", {
  title: `${content.next.title} | ${NAME}`,
  description: content.next.description,
  type: "article",
  body: `<h1>Where to go next</h1>${mdAt(content.next.body.replace(/\]\(\//g, "](" + BASE), 2)}`,
});
page("/certificate", { title: `Certificates | ${NAME}`, description: "Certificates for finishing the C/C++ Arena course and the Pro Track.", index: false, body: `<h1>Certificates</h1>` });

page("/profile", { title: `Your progress | ${NAME}`, description: "Your saved progress, ranks and settings.", index: false, body: `<h1>Profile</h1>` });

// ---------------------------------------------------------------- render
function render(p) {
  const url = p.route === "/" ? SITE + "/" : `${SITE}${p.route}/`;
  const head = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    p.index ? `<link rel="canonical" href="${url}" />` : `<meta name="robots" content="noindex" />`,
    `<meta property="og:site_name" content="${NAME}" />`,
    `<meta property="og:type" content="${p.type}" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE}/og-image.png" />`,
    `<meta property="og:image:alt" content="C/C++ Arena: learn C and C++ with a real compiler in your browser" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...(p.jsonld ? [].concat(p.jsonld).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`) : []),
  ].join("\n    ");
  const nav = `<header class="topbar"><a class="brand" href="${BASE}" aria-label="${NAME} home">${BRAND_MARK}<span class="brand-name">C/C++ <b>Arena</b></span></a><nav class="nav" aria-label="Main">${[
    ["/learn", "Learn"],
    ["/deathmatch", "Deathmatch"],
    ["/daily", "Daily"],
    ["/projects", "Projects"],
    ["/playground", "Playground"],
    ["/pro", "Pro"],
    ["/profile", "Profile"],
  ]
    .map(([r, t]) => `<a href="${link(r)}">${t}</a>`)
    .join("")}</nav></header>`;
  return template
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta name="description"[^>]*>/, "")
    .replace("</head>", `  ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${nav}<main id="main" class="main prerendered md">${slashLinks(p.body)}</main></div>`);
}

let written = 0;
for (const p of pages) {
  const dir = p.route === "/" ? DIST : path.join(DIST, p.route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), render(p));
  written++;
}

// Old numbered step addresses (/learn/<module>/<n>): GitHub Pages can't send redirects, so
// each gets a tiny page that forwards to the step's permanent address (keeping any #hash)
// and tells search engines where the page lives now.
let redirects = 0;
for (const m of content.modules) {
  const ids = m.numbered ?? m.steps.map((s) => s.id);
  const count = Math.max(ids.length, m.steps.length);
  for (let n = 1; n <= count; n++) {
    const id = n <= ids.length ? ids[n - 1] : m.steps[n - 1]?.id;
    const s = m.steps.find((x) => x.id === id);
    if (!s) continue;
    const to = link(stepPath(m, s));
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(s.title)} | ${NAME}</title>
<link rel="canonical" href="${SITE}${stepPath(m, s)}/"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${to}"><script>location.replace(${JSON.stringify(to)} + location.hash)</script></head>
<body><p>This lesson moved to <a href="${to}">${esc(s.title)}</a>.</p></body></html>\n`;
    const dir = path.join(DIST, "learn", m.id, String(n));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html);
    redirects++;
  }
}

// GitHub Pages serves 404.html for unknown paths; the app then shows its "not found" page.
fs.writeFileSync(
  path.join(DIST, "404.html"),
  render({ route: "/404", title: `Page not found | ${NAME}`, description: "This page doesn't exist.", index: false, type: "website", body: `<h1>Page not found</h1><p><a href="${BASE}">Go to the home page</a></p>` }),
);

const indexed = pages.filter((p) => p.index);
fs.writeFileSync(
  path.join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    indexed.map((p) => `  <url><loc>${p.route === "/" ? SITE + "/" : `${SITE}${p.route}/`}</loc><lastmod>${today}</lastmod></url>`).join("\n") +
    `\n</urlset>\n`,
);
// Search engines only read robots.txt at the domain root, so this one only counts when
// the site has its own domain; on a github.io project page, submit the sitemap in
// Google Search Console instead.
fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

// The service worker saves the app's built files when it installs (public/sw.js), so the
// site works offline after one visit. Its version follows the files and the home page.
const built = fs.readdirSync(path.join(DIST, "assets")).sort().map((f) => "assets/" + f);
const buildInfo = {
  version: crypto.createHash("sha256").update(built.join("\n")).update(fs.readFileSync(path.join(DIST, "index.html"))).digest("hex").slice(0, 12),
  files: built,
};
const swFile = path.join(DIST, "sw.js");
const placeholder = 'const BUILD = { version: "dev", files: [] };';
const sw = fs.readFileSync(swFile, "utf8");
if (!sw.includes(placeholder)) throw new Error("dist/sw.js has no BUILD placeholder to fill in");
fs.writeFileSync(swFile, sw.replace(placeholder, `const BUILD = ${JSON.stringify(buildInfo)};`));
console.log(`prerender: ${written} pages, ${redirects} old step addresses forwarded, ${indexed.length} in sitemap.xml, 404.html, robots.txt, ${built.length} files for offline use`);
