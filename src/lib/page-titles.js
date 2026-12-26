// Every page's <title>, shared by the app (src/lib/title.ts sets document.title) and the
// pre-renderer (scripts/prerender.mjs writes it into the HTML), so the title a search engine
// reads in the raw page is exactly the one the app shows. Keep them to about 60 characters,
// the suffix included, so search results don't cut them off.

export const SITE_NAME = "C/C++ Arena";
/** Where people write about abuse, copyright, privacy and security. Mistakes in lessons go to GitHub (src/lib/site.ts). */
export const CONTACT_EMAIL = "contact@cpparena.com";
export const HOME_TITLE = `${SITE_NAME}: learn C and C++ with an in-browser compiler`;
export const MAX_TITLE = 60;

const withSite = (name) => `${name} | ${SITE_NAME}`;
/**
 * A page's full title: its name, then the site's. A name too long for both (a few topics'
 * headlines) stands alone rather than being cut off in search results.
 */
export const fullTitle = (name) => (!name ? HOME_TITLE : withSite(name).length <= MAX_TITLE ? withSite(name) : name);

const langName = (lang) => (lang === "c" ? "C" : "C++");
/** The first of these names whose title fits with the site's name; the last one otherwise. */
const fit = (...names) => names.find((n) => withSite(n).length <= MAX_TITLE) ?? names[names.length - 1];

export const titles = {
  learn: () => "All C and C++ lessons",
  /** A module's page, /learn/<module>/. */
  module: (m) => fit(`${m.title}: ${langName(m.lang)} lessons`, `${m.title} (${langName(m.lang)})`, m.title),
  step: (m, s) => fit(`${s.title} · ${m.title} (${langName(m.lang)})`, `${s.title} (${m.title})`, `${s.title} (${langName(m.lang)})`, s.title),
  deathmatch: () => "Deathmatch: endless C and C++ drills",
  projects: () => "C and C++ projects for beginners to advanced",
  project: (p) => fit(`${p.title}: a ${langName(p.lang)} project`, `${p.title} (project)`, p.title),
  pro: () => "Pro Track: professional C and C++ projects",
  proProject: (p) => fit(`${p.title} (Pro Track)`, p.title),
  topics: (count) => `C and C++ topics explained (${count} guides)`,
  topic: (t) => t.title,
  visualize: () => "C and C++ memory visualizations",
  visual: (v) => fit(`${v.title}: ${langName(v.lang)} visualization`, `${v.title} (${langName(v.lang)})`, v.title),
  daily: () => "Daily C and C++ challenge",
  placement: () => "C and C++ placement quiz: where to start",
  playground: () => "Online C and C++ compiler in your browser",
  next: (next) => next.title,
  terms: () => "Terms and privacy",
  certificate: () => "Certificates",
  profile: () => "Your progress",
  notFound: () => "Page not found",
};
