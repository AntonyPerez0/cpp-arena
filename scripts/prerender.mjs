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
import YAML from "yaml";
import { withSlash } from "../src/lib/trailing-slash.js";
import { CONTACT_EMAIL, fullTitle, titles, SITE_NAME } from "../src/lib/page-titles.js";
import { TERMS_LEAD, TERMS_UPDATED, termsText } from "../src/lib/terms.js";
import { forwardPolicy, withPolicy } from "./csp.mjs";
import { contentDates, day, isoTime } from "./content-dates.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIST = path.join(ROOT, "dist");
// Host names are case-insensitive, but canonical links should match exactly what
// GitHub Pages serves (a lowercase host), even when the owner name has capitals.
const siteUrl = new URL(process.env.SITE_URL ?? "https://cpparena.com");
const SITE = `${siteUrl.protocol}//${siteUrl.host.toLowerCase()}${siteUrl.pathname}`.replace(/\/$/, "");
const BASE = process.env.BASE_PATH ?? "/";
const NAME = SITE_NAME;
// The logo, as in src/components/Brand.tsx, so the page looks the same before the app starts.
const BRAND_MARK = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="bm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5C6BC0"/><stop offset="0.55" stop-color="#3F75B8"/><stop offset="1" stop-color="#00599C"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#bm)"/><rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" stroke-opacity="0.25"/><path d="M17.6 10.1a7.2 7.2 0 1 0 0 11.8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M23.4 12.6v6.8M20 16h6.8" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
const content = loadContent();
const template = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
if (!template.includes('http-equiv="Content-Security-Policy"')) throw new Error("dist/index.html has no Content-Security-Policy (vite.config.ts)");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A site page's address, ending in a slash like its canonical link (/learn/, not /learn, which redirects). */
const link = (p) => withSlash(BASE + p.replace(/^\//, ""));
/** Gives links to site pages in generated HTML (Markdown text) their trailing slash. */
const slashLinks = (html) => html.replace(/<a href="(\/[^"]*)"/g, (_, href) => `<a href="${withSlash(href)}"`);
/**
 * Cloudflare, which delivers the site, rewrites email addresses in a page's HTML into something only its
 * script can read. It leaves what's between these comments alone: whole mailto: links, and addresses in text.
 */
const emailOff = (html) =>
  html.replace(/<a href="mailto:[^>]*>.*?<\/a>|<[^>]*>|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => (m.startsWith("<") && !m.startsWith('<a href="mailto:') ? m : `<!--email_off-->${m}<!--/email_off-->`));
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
function page(route, { title, description, body, index = true, type = "website", jsonld = null, modified = 0 }) {
  pages.push({ route, title, description, body, index, type, jsonld, modified });
}

// ---------------------------------------------------------------- dates
// When each page's content last changed (and, for articles, first appeared), from git
// history (scripts/content-dates.mjs): sitemap.xml's <lastmod> and the structured data's dates.
const dates = contentDates(ROOT);
const yamlFiles = (dir) =>
  fs
    .readdirSync(path.join(ROOT, dir))
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => `${dir}/${f}`);
const yamlId = (file) => YAML.parse(fs.readFileSync(path.join(ROOT, file), "utf8"))?.id;
/** Lesson modules: module id -> { file, modified, steps: step id -> modified }. */
const lessonDates = new Map();
for (const file of yamlFiles("content/lessons")) {
  const steps = new Map(dates.listItems(file, "steps").map((it) => [it.data.id, it.modified]));
  lessonDates.set(yamlId(file), { file, modified: dates.changed(file), steps });
}
/** Topics: slug -> { modified, published }. */
const topicDates = new Map();
for (const file of yamlFiles("content/topics"))
  for (const it of dates.listItems(file, "topics")) {
    const published = dates.added("content/topics", `^[ -]*slug: ${it.data.slug}$`);
    topicDates.set(it.data.slug, { modified: Math.max(it.modified, published), published });
  }
const fileDates = (dir) => new Map(yamlFiles(dir).map((file) => [yamlId(file), dates.changed(file)]));
const projectDates = fileDates("content/projects");
const visualDates = fileDates("content/visuals");
const proItems = new Map(dates.listItems("content/pro.yaml", "projects").map((it) => [it.data.dir, it.modified]));
const proDate = (p) => Math.max(proItems.get(p.dir) ?? 0, dates.changed(`pro-track/starter/projects/${p.dir}/README.md`));

// ---------------------------------------------------------------- structured data
const website = { "@type": "WebSite", name: NAME, url: SITE + "/" };
const organization = { "@type": "Organization", name: NAME, url: SITE + "/", logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png`, width: 512, height: 512 } };
/** The site's social image (public/og-image.png), the og:image of every page. */
const ogImage = `${SITE}/og-image.png`;
/** dateModified/datePublished, only where git history knows them. */
const datesLd = (modified, published = 0) => ({
  ...(published ? { datePublished: isoTime(published) } : {}),
  ...(modified ? { dateModified: isoTime(modified) } : {}),
});
/** A hub page that lists other pages: CollectionPage whose main entity is the ItemList of [name, route]. */
const collectionLd = (route, name, description, items, modified = 0) => ({
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  name,
  description,
  url: pageUrl(route),
  inLanguage: "en",
  isPartOf: website,
  ...datesLd(modified),
  mainEntity: {
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.map(([n, r], i) => ({ "@type": "ListItem", position: i + 1, name: n, url: pageUrl(r) })),
  },
});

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
const modById = new Map(content.modules.map((m) => [m.id, m]));
const courseRef = { "@type": "Course", name: courseLd.name, url: SITE + "/" };
const langName = (lang) => (lang === "c" ? "C" : "C++");
const drillTypes = { predict: "Predict the output", fill: "Fill the blank", bug: "Spot the bug", compiles: "Will it compile?", choice: "Pick one", boss: "Boss rep" };
const drillsByModule = new Map();
for (const d of content.drills) drillsByModule.set(d.topic, (drillsByModule.get(d.topic) ?? 0) + 1);
const interviewCount = drillsByModule.get("interview") ?? 0;

const phases = [];
for (const m of content.modules) {
  let ph = phases.find((p) => p.name === m.phase);
  if (!ph) phases.push((ph = { name: m.phase, modules: [] }));
  ph.modules.push(m);
}

// The home page: the app's own copy (src/pages/Home.tsx) for its sections that don't depend on the learner's progress.
page("/", {
  title: fullTitle(null),
  description: `Free interactive C and C++ course: ${stepCount} exercises compiled by real Clang in your browser, from printf to C++20, data structures, projects and a professional track.`,
  jsonld: [courseLd, { "@context": "https://schema.org", ...website }],
  modified: dates.changed("src/pages/Home.tsx", "content"),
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
</ul>
<h2>Read a little, write a lot, get real feedback</h2>
<p>Each lesson is one idea and one exercise. You learn by typing code that has to compile and pass tests, not by watching.</p>
<ol>
<li><strong>Learn one idea.</strong> A short explanation with a worked example you can run. Early steps are fill-in-the-blank, later ones have you write most of the code.</li>
<li><strong>Write the code.</strong> A real editor with syntax highlighting, hints you reveal one at a time, and a symbol bar for typing code on a phone.</li>
<li><strong>Compile and check it.</strong> Clang compiles your program and tests check its output. Compiler errors come with an explanation in plain English.</li>
</ol>
<h2>A path, not a pile of tutorials</h2>
<p>${stepCount} lessons in ${phases.length} stages, in the order that makes each idea easy. Drills unlock as you finish the lessons that teach them.</p>
<ol>${phases.map((ph) => `<li>${esc(ph.name)}: ${ph.modules.length} ${ph.modules.length === 1 ? "module" : "modules"}, ${ph.modules.reduce((a, m) => a + m.steps.length, 0)} lessons</li>`).join("")}</ol>
<h2>Frequently asked questions</h2>
<h3>Is it really free?</h3>
<p>Yes. Every lesson, drill and project, and the whole Pro Track, is free. The site's code is open source under the MIT license, on GitHub.</p>
<h3>Do I need to install anything?</h3>
<p>No. The first time you run code, your browser downloads the Clang compiler once and keeps it, so later visits load it from the cache. When your browser reports mobile data, it asks first.</p>
<h3>Do I need an account?</h3>
<p>No. Your progress is saved in your browser. To move it to another device, use a transfer link or a secret GitHub Gist from your profile.</p>
<h3>Which compiler and language versions does it use?</h3>
<p>Clang 20 compiled to WebAssembly. C code is compiled as C17 and C++ as C++20, with warnings on (<code>-Wall -Wextra</code>), and C++ exceptions work.</p>
<h3>Can I learn on my phone, or without a connection?</h3>
<p>Yes. Every page fits a phone screen, and a symbol bar puts code characters one tap away. After one visit, the site and a downloaded compiler also work offline.</p>
<h3>I already know some C or C++. Where should I start?</h3>
<p>Take the <a href="${link("/placement")}">placement quiz</a>: ${(content.placement ?? []).length} quick questions that mark the modules you already know, so you can skip them.</p>`,
});

const learnModified = dates.changed("src/pages/Learn.tsx", "content/lessons");
page("/learn", {
  title: fullTitle(titles.learn()),
  description: `The full curriculum: ${moduleCount} modules and ${stepCount} interactive steps covering C, C++, the standard library, modern C++, data structures and algorithms.`,
  modified: learnModified,
  jsonld: [
    collectionLd("/learn", "All C and C++ lessons", `${moduleCount} modules and ${stepCount} interactive steps, from printf to C++20.`, content.modules.map((m) => [m.title, `/learn/${m.id}`]), learnModified),
    breadcrumbs(["Learn", "/learn"]),
  ],
  // The intro paragraph is the app's (src/pages/Learn.tsx), with its classes: it's the page's largest
  // text, so with it here the app's render doesn't paint a larger element (a later LCP).
  body:
    `<div class="learn"><div class="page-head"><h1>Learn</h1><p class="muted">C first, because it makes memory and pointers concrete. Then C++, where RAII and the standard library solve the problems you felt in C.</p></div></div>` +
    phases
      .map(
        (ph) =>
          `<h2>${esc(ph.name)}</h2><ul>` +
          ph.modules
            .map((m) => `<li><a href="${link(`/learn/${m.id}`)}">${esc(m.title)}</a>: ${esc(m.summary)} <a href="${link(stepPath(m, m.steps[0]))}">Start: ${esc(m.steps[0].title)}</a></li>`)
            .join("") +
          `</ul>`,
      )
      .join(""),
});

// Each module's page, /learn/<module>/: its summary and steps (src/pages/ModulePage.tsx).
content.modules.forEach((m, mi) => {
  const lang = langName(m.lang);
  const route = `/learn/${m.id}`;
  const modified = lessonDates.get(m.id)?.modified ?? 0;
  const prev = content.modules[mi - 1];
  const after = content.modules[mi + 1];
  page(route, {
    title: fullTitle(titles.module(m)),
    description: summary(`${m.summary} ${m.steps.length} interactive ${lang} lessons, each checked by a real compiler in your browser.`),
    modified,
    jsonld: [
      collectionLd(route, `${m.title} (${lang})`, m.summary, m.steps.map((s) => [s.title, stepPath(m, s)]), modified),
      breadcrumbs(["Learn", "/learn"], [m.title, route]),
    ],
    body: `<nav aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › ${esc(m.phase)}</nav>
<h1>${esc(m.title)}</h1>
<p>${lang} · ${esc(m.summary)}</p>
<p>${m.steps.length} steps · ${drillsByModule.get(m.id) ?? 0} Deathmatch drills</p>
<p><a href="${link(stepPath(m, m.steps[0]))}">Start the module: ${esc(m.steps[0].title)}</a></p>
<h2>Steps</h2>
<ol>${m.steps.map((s) => `<li><a href="${link(stepPath(m, s))}">${esc(s.title)}</a>: ${esc(summary(s.text, 140))}</li>`).join("")}</ol>
<p>${prev ? `<a href="${link(`/learn/${prev.id}`)}">Previous module: ${esc(prev.title)}</a>` : ""} ${after ? `<a href="${link(`/learn/${after.id}`)}">Next module: ${esc(after.title)}</a>` : ""}</p>`,
  });
});

for (const m of content.modules) {
  m.steps.forEach((s, i) => {
    const prev = i > 0 ? `<a href="${link(stepPath(m, m.steps[i - 1]))}">Previous: ${esc(m.steps[i - 1].title)}</a>` : "";
    const next = i + 1 < m.steps.length ? `<a href="${link(stepPath(m, m.steps[i + 1]))}">Next: ${esc(m.steps[i + 1].title)}</a>` : "";
    const modified = lessonDates.get(m.id)?.steps.get(s.id) ?? 0;
    page(stepPath(m, s), {
      title: fullTitle(titles.step(m, s)),
      description: summary(s.text),
      type: "article",
      modified,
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
          programmingLanguage: langName(m.lang),
          ...datesLd(modified),
          isPartOf: courseRef,
          url: `${SITE}${stepPath(m, s)}/`,
        },
        breadcrumbs(["Learn", "/learn"], [m.title, `/learn/${m.id}`], [s.title, stepPath(m, s)]),
      ],
      body: `<nav aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › ${esc(m.phase)} › <a href="${link(`/learn/${m.id}`)}">${esc(m.title)}</a></nav>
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

// The Deathmatch lobby's text (src/pages/Deathmatch.tsx), the modes and the drills by topic.
const dmModified = dates.changed("src/pages/Deathmatch.tsx", "content/drills");
const drillModules = content.modules.filter((m) => drillsByModule.has(m.id));
page("/deathmatch", {
  title: fullTitle(titles.deathmatch()),
  description: `${content.drills.length} quick drills: predict the output, fill the token, spot the bug, will it compile. One life, ranked from Silver I to The Global Elite.`,
  modified: dmModified,
  jsonld: [
    { "@context": "https://schema.org", "@type": "WebPage", name: "Deathmatch: endless C and C++ drills", url: pageUrl("/deathmatch"), inLanguage: "en", isPartOf: website, ...datesLd(dmModified) },
    breadcrumbs(["Deathmatch", "/deathmatch"]),
  ],
  body: `<h1>Deathmatch</h1><p>Endless reps from everything you've unlocked. Quick reps check instantly; every 8th rep is a boss rep you compile for real. Items you miss show up more often until you own them.</p>
<h2>Modes</h2>
<ul>
<li><strong>Deathmatch:</strong> 1 life. One miss ends the run. Counts toward your rank.</li>
<li><strong>Casual:</strong> 3 lives. A miss resets your streak and shows the explanation.</li>
<li><strong>Warm-up:</strong> Spaced review: only drills that are due, weakest first. 3 lives.</li>
<li><strong>Interview prep:</strong> ${interviewCount} classic C and C++ interview questions. 3 lives. Open to everyone.</li>
</ul>
<h2>Kinds of rep</h2>
<ul>${Object.entries(drillTypes)
    .map(([type, label]) => [label, content.drills.filter((d) => d.type === type).length])
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `<li>${label}: ${n} drills</li>`)
    .join("")}</ul>
<h2>Maps (topics)</h2>
<p>Each lesson module's drills unlock as you finish the steps that teach them.</p>
<ul>${drillModules.map((m) => `<li><a href="${link(`/learn/${m.id}`)}">${esc(m.title)}</a> (${langName(m.lang)}): ${drillsByModule.get(m.id)} drills</li>`).join("")}</ul>`,
});

const projectsModified = dates.changed("src/pages/Projects.tsx", "content/projects");
page("/projects", {
  title: fullTitle(titles.projects()),
  description: `${content.projects.length} projects built milestone by milestone: a calculator, a text adventure, a memory allocator, your own vector<T>, an expression interpreter and more.`,
  modified: projectsModified,
  jsonld: [
    collectionLd("/projects", "C and C++ projects", `${content.projects.length} projects built milestone by milestone.`, content.projects.map((p) => [p.title, `/projects/${p.id}`]), projectsModified),
    breadcrumbs(["Projects", "/projects"]),
  ],
  body: `<h1>Projects</h1><ul>` + content.projects.map((p) => `<li><a href="${link(`/projects/${p.id}`)}">${esc(p.title)}</a>: ${esc(p.summary)}</li>`).join("") + `</ul>`,
});
for (const p of content.projects) {
  const after = p.after ? modById.get(p.after) : null;
  page(`/projects/${p.id}`, {
    title: fullTitle(titles.project(p)),
    description: summary(p.summary),
    modified: projectDates.get(p.id) ?? 0,
    jsonld: breadcrumbs(["Projects", "/projects"], [p.title, `/projects/${p.id}`]),
    body: `<h1>${esc(p.title)}</h1><p>${esc(p.summary)}</p>
<p>${esc(p.level)} · ${langName(p.lang)} · ${p.milestones.length} milestones${after ? ` · after <a href="${link(`/learn/${after.id}`)}">${esc(after.title)}</a>` : ""}</p>
<h2>Milestones</h2>
<ol>${p.milestones.map((ms) => `<li><h3>${esc(ms.title)}</h3>\n${mdAt(ms.text, 4)}</li>`).join("")}</ol>`,
  });
}

const proModified = dates.changed("src/pages/Pro.tsx", "content/pro.yaml", "pro-track/starter/projects/*/README.md");
page("/pro", {
  title: fullTitle(titles.pro()),
  description: `${content.pro.length} projects on a real machine with CMake, Git, gdb, sanitizers, GoogleTest, clang-tidy, profiling, threads and sockets, graded by GitHub Actions.`,
  modified: proModified,
  jsonld: [
    collectionLd("/pro", "Pro Track: professional C and C++ projects", `${content.pro.length} projects on a real machine, graded by GitHub Actions.`, content.pro.map((p) => [p.title, `/pro/${p.id}`]), proModified),
    breadcrumbs(["Pro Track", "/pro"]),
  ],
  body: `<h1>Pro Track</h1><ul>` + content.pro.map((p) => `<li><a href="${link(`/pro/${p.id}`)}">${esc(p.title)}</a>: ${esc(p.summary)}</li>`).join("") + `</ul>`,
});
for (const p of content.pro) {
  page(`/pro/${p.id}`, {
    title: fullTitle(titles.proProject(p)),
    description: summary(p.summary),
    type: "article",
    modified: proDate(p),
    jsonld: breadcrumbs(["Pro Track", "/pro"], [p.title, `/pro/${p.id}`]),
    body: `<h1>${esc(p.title)}</h1>${md(p.readme.replace(/^# .*\n+/, ""))}`,
  });
}

// ---------------------------------------------------------------- topics, visualizations, quizzes
const topics = content.topics ?? [];
const visuals = fs.existsSync(path.join(ROOT, "src/generated/visuals.json")) ? JSON.parse(fs.readFileSync(path.join(ROOT, "src/generated/visuals.json"), "utf8")) : [];
const visById = new Map(visuals.map((v) => [v.id, v]));
const topicsModified = dates.changed("src/pages/Topics.tsx", "content/topics");
page("/topics", {
  title: fullTitle(titles.topics(topics.length)),
  description: "Short, tested explanations of C and C++: pointers, memory, structs, classes, RAII, smart pointers, move semantics, the STL, Big-O and more.",
  modified: topicsModified,
  jsonld: [
    collectionLd("/topics", "C and C++ topics explained", "Short, tested explanations of C and C++.", topics.map((t) => [t.title, `/topics/${t.slug}`]), topicsModified),
    breadcrumbs(["Topics", "/topics"]),
  ],
  body: `<h1>C and C++ topics</h1><ul>` + topics.map((t) => `<li><a href="${link(`/topics/${t.slug}`)}">${esc(t.title)}</a>: ${esc(t.description)}</li>`).join("") + `</ul>`,
});
for (const t of topics) {
  const lang = langName(t.lang);
  const vis = t.visual ? visById.get(t.visual) : null;
  const { modified = 0, published = 0 } = topicDates.get(t.slug) ?? {};
  page(`/topics/${t.slug}`, {
    title: fullTitle(titles.topic(t)),
    description: t.description,
    type: "article",
    modified,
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
        mainEntityOfPage: `${SITE}/topics/${t.slug}/`,
        image: ogImage,
        author: organization,
        publisher: organization,
        ...datesLd(modified, published),
        isPartOf: courseRef,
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

const visualizeModified = dates.changed("src/pages/Visualize.tsx", "content/visuals");
page("/visualize", {
  title: fullTitle(titles.visualize()),
  description: `${visuals.length} step-by-step visualizations of real programs: the stack, the heap and every pointer drawn as an arrow, recorded with a debugger.`,
  modified: visualizeModified,
  jsonld: [
    collectionLd("/visualize", "C and C++ memory visualizations", `${visuals.length} step-by-step visualizations of real programs.`, visuals.map((v) => [v.title, `/visualize/${v.id}`]), visualizeModified),
    breadcrumbs(["Watch code run", "/visualize"]),
  ],
  body: `<h1>Watch code run</h1><p>Step through real programs one line at a time and see the stack, the heap and every pointer.</p><ul>` + visuals.map((v) => `<li><a href="${link(`/visualize/${v.id}`)}">${esc(v.title)}</a>: ${esc(v.summary)}</li>`).join("") + `</ul>`,
});
for (const v of visuals) {
  const m = modById.get(v.module);
  page(`/visualize/${v.id}`, {
    title: fullTitle(titles.visual(v)),
    description: summary(v.summary + " " + v.text),
    type: "article",
    modified: visualDates.get(v.id) ?? 0,
    jsonld: breadcrumbs(["Watch code run", "/visualize"], [v.title, `/visualize/${v.id}`]),
    body: `<nav aria-label="Breadcrumb"><a href="${link("/visualize")}">Watch code run</a> › ${esc(m?.title ?? "")}</nav>
<h1>${esc(v.title)}</h1>
${md(v.text)}
<pre><code>${esc(v.code)}</code></pre>
<p>Output:</p><pre><code>${esc(v.out)}</code></pre>
${m ? `<p>From the lesson: <a href="${link(stepPath(m, m.steps.find((s) => s.id === v.steps?.[0]) ?? m.steps[0]))}">${esc(m.title)}</a></p>` : ""}`,
  });
}

// The daily challenge is picked in the browser by the learner's date (src/pages/Daily.tsx), so the
// page's HTML describes it and what it draws from rather than showing one day's problem.
const dailyPool = content.drills.filter((d) => d.type !== "boss");
const dailyModified = dates.changed("src/pages/Daily.tsx", "content/drills");
page("/daily", {
  title: fullTitle(titles.daily()),
  description: "One quick C or C++ problem a day, the same for everyone. Keep your streak going.",
  modified: dailyModified,
  jsonld: [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Daily C and C++ challenge",
      description: "One quick C or C++ problem a day, the same for everyone.",
      url: pageUrl("/daily"),
      inLanguage: "en",
      isPartOf: website,
      ...datesLd(dailyModified),
    },
    breadcrumbs(["Daily challenge", "/daily"]),
  ],
  body: `<h1>Daily challenge</h1><p>One problem a day, the same for everyone. Answer it to keep your streak going. A new one appears at midnight.</p>
<h2>How it works</h2>
<ul>
<li>Each day's problem is one of the ${dailyPool.length} Deathmatch drills, picked by the date, so everyone gets the same one.</li>
<li>Your streak counts the days in a row you've answered, and the last 14 days show which ones you solved. A wrong answer still keeps the streak.</li>
<li>After you answer, the explanation shows why, and you can keep going in <a href="${link("/deathmatch")}">Deathmatch</a>.</li>
<li>Your results stay in your browser. No account needed.</li>
</ul>
<h2>Kinds of problem</h2>
<ul>${Object.entries(drillTypes)
    .filter(([type]) => dailyPool.some((d) => d.type === type))
    .map(([, label]) => `<li>${label}</li>`)
    .join("")}</ul>
<h2>Topics</h2>
<p>Problems come from every lesson module${interviewCount ? ", plus classic interview questions" : ""}:</p>
<ul>${drillModules.map((m) => `<li><a href="${link(`/learn/${m.id}`)}">${esc(m.title)}</a> (${langName(m.lang)})</li>`).join("")}</ul>`,
});

// The placement quiz's intro (src/pages/Placement.tsx) and the modules its questions check, in order.
const placement = content.placement ?? [];
const placementModified = dates.changed("src/pages/Placement.tsx", "content/placement.yaml");
page("/placement", {
  title: fullTitle(titles.placement()),
  description: `${placement.length} quick questions from printf to smart pointers that show which lessons you can skip.`,
  modified: placementModified,
  jsonld: [
    {
      "@context": "https://schema.org",
      "@type": "Quiz",
      name: "C and C++ placement quiz",
      description: `${placement.length} quick questions from printf to smart pointers that show which lessons you can skip.`,
      url: pageUrl("/placement"),
      inLanguage: "en",
      isAccessibleForFree: true,
      educationalLevel: "Beginner to advanced",
      about: [...new Set(placement.map((q) => modById.get(q.module)?.title).filter(Boolean))].map((name) => ({ "@type": "Thing", name })),
      isPartOf: courseRef,
      ...datesLd(placementModified),
    },
    breadcrumbs(["Placement quiz", "/placement"]),
  ],
  body: `<h1>Placement quiz</h1><p>Already know some C or C++? Answer ${placement.length} quick questions, from printing and loops up to smart pointers and algorithms. The first one you miss shows where to start, and you can skip the modules before it.</p>
<p>Take your time and don't guess: a wrong guess only means starting a bit earlier, while a lucky guess could skip something you need. There's no penalty either way, and you can take it again.</p>
<h2>What it checks</h2>
<p>One question per milestone in the curriculum, in order:</p>
<ol>${placement
    .map((q) => modById.get(q.module))
    .filter(Boolean)
    .map((m) => `<li><a href="${link(`/learn/${m.id}`)}">${esc(m.title)}</a> (${langName(m.lang)})</li>`)
    .join("")}</ol>
<p>New to C? <a href="${link(firstStepPath("c-hello"))}">Start from lesson 1</a>.</p>`,
});

const playgroundModified = dates.changed("src/pages/Playground.tsx");
page("/playground", {
  title: fullTitle(titles.playground()),
  description: "Write, compile and run C and C++ programs in your browser with a real Clang compiler. Free, no sign-up, with input, compiler errors in plain English and share links.",
  modified: playgroundModified,
  jsonld: [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "C/C++ Arena Playground",
      description: "Write, compile and run C and C++ programs in your browser with a real Clang compiler.",
      url: pageUrl("/playground"),
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires WebAssembly",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
      provider: organization,
      ...datesLd(playgroundModified),
    },
    breadcrumbs(["Playground", "/playground"]),
  ],
  body: `<h1>Playground</h1>
<p>Write any C or C++ program and run it here. It's compiled by a real Clang compiler that runs inside your browser, so nothing is uploaded and it keeps working offline once loaded.</p>
<ul>
<li>C17 and C++20, including C++ exceptions.</li>
<li>Give your program input, and see its output, crashes and compiler errors explained in plain English.</li>
<li>Your code is saved in your browser, and Share makes a link that carries it.</li>
</ul>
<p>New to C or C++? <a href="${link("/learn")}">Start the course</a>.</p>`,
});

const nextModified = dates.changed("content/next.yaml", "src/pages/Next.tsx");
page("/next", {
  title: fullTitle(titles.next(content.next)),
  description: content.next.description,
  type: "article",
  modified: nextModified,
  jsonld: [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: content.next.title,
      description: content.next.description,
      url: pageUrl("/next"),
      mainEntityOfPage: pageUrl("/next"),
      inLanguage: "en",
      image: ogImage,
      author: organization,
      publisher: organization,
      ...datesLd(nextModified, dates.added("content/next.yaml")),
      isPartOf: courseRef,
    },
    breadcrumbs(["Where to go next", "/next"]),
  ],
  body: `<h1>Where to go next</h1>${mdAt(content.next.body.replace(/\]\(\//g, "](" + BASE), 2)}`,
});
// Terms and privacy: the app's own text (src/pages/terms.md).
const termsModified = dates.changed("src/pages/terms.md", "src/lib/terms.js");
page("/terms", {
  title: fullTitle(titles.terms()),
  description: TERMS_LEAD,
  modified: termsModified,
  jsonld: [
    { "@context": "https://schema.org", "@type": "WebPage", name: "Terms and privacy", description: TERMS_LEAD, url: pageUrl("/terms"), inLanguage: "en", isPartOf: website, ...datesLd(termsModified) },
    breadcrumbs(["Terms and privacy", "/terms"]),
  ],
  body: `<h1>Terms and privacy</h1><p>${esc(TERMS_LEAD)}</p><p>Last updated: ${TERMS_UPDATED}.</p>
${md(termsText(fs.readFileSync(path.join(ROOT, "src/pages/terms.md"), "utf8"), BASE))}`,
});
page("/certificate", { title: fullTitle(titles.certificate()), description: "Certificates for finishing the C/C++ Arena course and the Pro Track.", index: false, body: `<h1>Certificates</h1>` });

page("/profile", { title: fullTitle(titles.profile()), description: "Your saved progress, ranks and settings.", index: false, body: `<h1>Profile</h1>` });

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
  const footer = `<footer class="footer"><div class="footer-inner footer-col"><ul><li><a href="${link("/terms")}">Terms and privacy</a></li><li><a href="mailto:${CONTACT_EMAIL}">Contact</a></li></ul></div></footer>`;
  return template
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta name="description"[^>]*>/, "")
    .replace("</head>", `  ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${nav}<main id="main" class="main prerendered md">${emailOff(slashLinks(p.body))}</main>${emailOff(footer)}</div>`);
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
    fs.writeFileSync(path.join(dir, "index.html"), withPolicy(html, forwardPolicy(html)));
    redirects++;
  }
}

// GitHub Pages serves 404.html for unknown paths; the app then shows its "not found" page.
fs.writeFileSync(
  path.join(DIST, "404.html"),
  render({ route: "/404", title: fullTitle(titles.notFound()), description: "This page doesn't exist.", index: false, type: "website", body: `<h1>Page not found</h1><p><a href="${BASE}">Go to the home page</a></p>` }),
);

const indexed = pages.filter((p) => p.index);
fs.writeFileSync(
  path.join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    indexed.map((p) => `  <url><loc>${pageUrl(p.route)}</loc>${p.modified ? `<lastmod>${day(p.modified)}</lastmod>` : ""}</url>`).join("\n") +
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
