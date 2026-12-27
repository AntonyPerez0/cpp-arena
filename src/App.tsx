import { BrowserRouter, Route, Routes, matchRoutes, useLocation, useNavigate as useRouterNavigate } from "react-router-dom";
import { Link, NavLink, withSlash } from "./lib/router";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, Moon, Sun, X } from "lucide-react";
import { BrandMark } from "./components/Brand";
import { ArenaFamily, ArenaMenuLinks, ArenaSwitcher } from "./components/Arenas";
import AgreementDialog from "./components/AgreementDialog";
import CompilerBadge from "./components/CompilerBadge";
import { patchSettings, useStore } from "./state/store";
import { useAppearance, useResolvedTheme } from "./lib/appearance";
import { CONTACT_EMAIL } from "./lib/page-titles.js";
import { REPO_URL } from "./lib/site";
import { lazyPage } from "./lib/lazyPage";
import { need, needModule } from "./content";

// Each page's code (and the editor, for pages that have one) loads when the page is first
// opened, with the content it needs, so no page downloads the whole site.
const topicsPage = () => import("./pages/Topics");
const visualizePage = () => import("./pages/Visualize");
const routes = [
  { path: "/", page: lazyPage(() => import("./pages/Home")) },
  { path: "/learn", page: lazyPage(() => import("./pages/Learn")) },
  { path: "/learn/:moduleId", page: lazyPage(() => import("./pages/ModulePage")) },
  { path: "/learn/:moduleId/:stepKey", page: lazyPage(() => import("./pages/StepPage"), (p) => needModule(p.moduleId ?? "")) },
  { path: "/deathmatch", page: lazyPage(() => import("./pages/Deathmatch"), () => need("drills")) },
  { path: "/projects", page: lazyPage(() => import("./pages/Projects"), () => need("projects")) },
  { path: "/projects/:projectId", page: lazyPage(() => import("./pages/ProjectPage"), () => need("projects")) },
  { path: "/pro", page: lazyPage(() => import("./pages/Pro"), () => need("pro")) },
  { path: "/pro/:projectId", page: lazyPage(() => import("./pages/ProPage"), () => need("pro")) },
  { path: "/profile", page: lazyPage(() => import("./pages/Profile"), () => need("drills")) },
  { path: "/placement", page: lazyPage(() => import("./pages/Placement")) },
  { path: "/daily", page: lazyPage(() => import("./pages/Daily"), () => need("drills")) },
  { path: "/certificate", page: lazyPage(() => import("./pages/Certificate"), () => need("pro")) },
  { path: "/next", page: lazyPage(() => import("./pages/Next")) },
  { path: "/terms", page: lazyPage(() => import("./pages/Terms")) },
  { path: "/playground", page: lazyPage(() => import("./pages/Playground")) },
  { path: "/topics", page: lazyPage(() => topicsPage().then((m) => ({ default: m.TopicIndex })), () => need("topics")) },
  { path: "/topics/:slug", page: lazyPage(() => topicsPage().then((m) => ({ default: m.TopicPage })), () => need("topics")) },
  { path: "/visualize", page: lazyPage(() => visualizePage().then((m) => ({ default: m.VisualIndex }))) },
  { path: "/visualize/:id", page: lazyPage(() => visualizePage().then((m) => ({ default: m.VisualPage }))) },
  { path: "*", page: lazyPage(() => import("./pages/NotFound")) },
];

/** Load the page at this address (a path including the site's base) before the app first renders. */
export function preloadPage(pathname: string): Promise<void> {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const path = pathname.startsWith(base) ? pathname.slice(base.length) || "/" : pathname;
  const match = matchRoutes(routes, path)?.[0];
  return match ? match.route.page.preload(match.params) : Promise.resolve();
}

/**
 * A page's address always ends in a slash, like its canonical link (/learn/, not /learn).
 * Fixes the address bar in place if one is opened without it (the dev server, an old link).
 */
function TrailingSlash() {
  const { pathname, search, hash } = useLocation();
  const navigate = useRouterNavigate();
  const fixed = withSlash(pathname);
  useEffect(() => {
    if (fixed !== pathname) navigate(fixed + search + hash, { replace: true });
  }, [fixed, pathname, search, hash, navigate]);
  return null;
}

/** On navigation: scroll to the top and move keyboard/screen-reader focus to the new page's content. */
function RouteChange() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (first.current) {
      first.current = false;
      return;
    }
    const main = document.getElementById("main");
    const heading = main?.querySelector("h1");
    const target = heading instanceof HTMLElement ? heading : main;
    if (target && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target?.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}

function ThemeToggle() {
  const theme = useResolvedTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button className="theme-toggle" onClick={() => patchSettings({ theme: next })} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      {theme === "dark" ? <Sun className="icon" aria-hidden="true" /> : <Moon className="icon" aria-hidden="true" />}
    </button>
  );
}

const ext = (label: string) => <span className="visually-hidden"> ({label})</span>;

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="footer-col">
      <h2>{title}</h2>
      <ul>{children}</ul>
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-grid">
          <div className="footer-brand">
            <Link to="/" className="brand" aria-label="C/C++ Arena home">
              <BrandMark />
              <span className="brand-name">
                C/C++ <b>Arena</b>
              </span>
            </Link>
            <p>Learn C and C++ with a real compiler that runs right in your browser.</p>
          </div>
          <FooterCol title="Learn">
            <li><Link to="/learn">Curriculum</Link></li>
            <li><Link to="/projects">Projects</Link></li>
            <li><Link to="/pro">Pro Track</Link></li>
            <li><Link to="/topics">C and C++ topics</Link></li>
          </FooterCol>
          <FooterCol title="Practice">
            <li><Link to="/deathmatch">Deathmatch</Link></li>
            <li><Link to="/daily">Daily challenge</Link></li>
            <li><Link to="/deathmatch">Interview prep</Link></li>
            <li><Link to="/placement">Placement quiz</Link></li>
          </FooterCol>
          <FooterCol title="Tools">
            <li><Link to="/playground">Playground</Link></li>
            <li><Link to="/visualize">Watch code run</Link></li>
            <li><Link to="/certificate">Certificates</Link></li>
            <li><Link to="/next">Where to go next</Link></li>
          </FooterCol>
          <FooterCol title="Project">
            <li>
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                Source on GitHub{ext("opens in a new tab")}
              </a>
            </li>
            <li>
              <a href={`${REPO_URL}/issues/new`} target="_blank" rel="noopener noreferrer">
                Report a problem{ext("opens GitHub in a new tab")}
              </a>
            </li>
            <li><a href={`mailto:${CONTACT_EMAIL}`}>Contact</a></li>
            <li><Link to="/profile">Your progress</Link></li>
            <li><Link to="/terms">Terms and privacy</Link></li>
          </FooterCol>
        </div>
        <ArenaFamily />
        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} C/C++ Arena. Free, with open-source code.</p>
          <p>Your progress stays in your browser unless you choose to sync it.</p>
        </div>
      </div>
    </footer>
  );
}

const NAV: [string, string][] = [
  ["/learn", "Learn"],
  ["/deathmatch", "Deathmatch"],
  ["/daily", "Daily"],
  ["/projects", "Projects"],
  ["/playground", "Playground"],
  ["/pro", "Pro"],
  ["/profile", "Profile"],
];

/** The site header: the full navigation on wide screens, a menu button on phones and tablets. */
function Header() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const menuRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="C/C++ Arena home">
        <BrandMark />
        <span className="brand-name">
          C/C++ <b>Arena</b>
        </span>
      </Link>
      <nav id="main-nav" className={open ? "nav nav-open" : "nav"} aria-label="Main">
        {NAV.map(([to, label]) => (
          <NavLink key={to} to={to}>
            {label}
          </NavLink>
        ))}
        <div className="nav-extra">
          <Link to="/topics">C and C++ topics</Link>
          <Link to="/visualize">Watch code run</Link>
          <Link to="/placement">Placement quiz</Link>
          <ArenaMenuLinks />
          <div className="nav-theme">
            <span>Theme</span>
            <ThemeToggle />
          </div>
        </div>
      </nav>
      <div className="topbar-right">
        <CompilerBadge compact />
        <ArenaSwitcher onOpen={() => setOpen(false)} />
        <ThemeToggle />
        <Link to="/learn" className="btn btn-primary btn-sm topbar-cta">
          Start learning
        </Link>
        <button
          ref={menuRef}
          className="icon-btn menu-btn"
          aria-expanded={open}
          aria-controls="main-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="icon" aria-hidden="true" /> : <Menu className="icon" aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
}

/** Full-width pages (the landing page) lay out their own sections. */
function Main({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <main className={pathname === "/" ? "main main-full" : "main"} id="main" tabIndex={-1}>
      {children}
    </main>
  );
}

export default function App() {
  useAppearance();
  useStore((s) => s.settings.theme);
  return (
    // The base keeps its slash, so the home link is /cpp-arena/ (not /cpp-arena) on a project page.
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <TrailingSlash />
      <RouteChange />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <Main>
        {/* Navigation waits for the next page in a transition, so this shows only if a page is opened before it has loaded. */}
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Routes>
            {routes.map(({ path, page: Page }) => (
              <Route key={path} path={path} element={<Page />} />
            ))}
          </Routes>
        </Suspense>
      </Main>
      <Footer />
      <AgreementDialog />
    </BrowserRouter>
  );
}
