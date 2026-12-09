import { useParams } from "react-router-dom";
import { Check, ChevronRight } from "lucide-react";
import { Link } from "../lib/router";
import { drillsByTopic, moduleById, modules, stepPath } from "../content";
import { useStore } from "../state/store";
import { moduleProgress } from "../state/derived";
import { titles, useTitle } from "../lib/title";
import NotFound from "./NotFound";

/**
 * A module's page, /learn/<module>/: what it covers and its steps in order.
 * scripts/prerender.mjs writes the same outline into the page's HTML.
 */
export default function ModulePage() {
  const { moduleId } = useParams();
  const m = moduleById.get(moduleId ?? "");
  useTitle(m ? titles.module(m) : "Page not found");
  const s = useStore((x) => x);
  if (!m) return <NotFound />;
  const p = moduleProgress(s, m.id);
  const next = m.steps.find((st) => !s.steps[st.id]?.done) ?? m.steps[0];
  const i = modules.indexOf(m);
  const prev = modules[i - 1];
  const after = modules[i + 1];
  const lang = m.lang === "c" ? "C" : "C++";
  return (
    <div className="narrow module-page">
      <div className="crumbs">
        <Link to="/learn">Learn</Link> <ChevronRight className="icon" aria-hidden="true" /> <span>{m.phase}</span>
      </div>
      <div className="page-head">
        <h1>{m.title}</h1>
        <p className="muted">
          <span className={"lang-tag lang-" + m.lang}>{lang}</span> {m.summary}
        </p>
        <p className="small">
          {m.steps.length} steps · {p.done} done · {drillsByTopic.get(m.id) ?? 0} Deathmatch drills
        </p>
        <Link className="btn btn-primary" to={stepPath(m, next)}>
          {p.done === 0 ? "Start the module" : p.done === p.total ? "Review the module" : "Continue"}
        </Link>
      </div>
      <h2>Steps</h2>
      <ol className="steplist">
        {m.steps.map((st, k) => {
          const done = !!s.steps[st.id]?.done;
          return (
            <li key={st.id} className={done ? "done" : ""}>
              <Link to={stepPath(m, st)}>
                <span className="step-check" aria-hidden="true">{done ? <Check className="icon" /> : k + 1}</span>
                <span className="step-title">{st.title}</span>
                {done && <span className="visually-hidden"> (done)</span>}
                <span className={"kind-tag kind-" + st.kind}>{st.kind === "fill" ? "fill in" : st.mode === "harness" ? "write function" : "write code"}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <nav className="row-between module-pager" aria-label="Modules">
        {prev ? <Link to={`/learn/${prev.id}`}>‹ {prev.title}</Link> : <span />}
        {after ? <Link to={`/learn/${after.id}`}>{after.title} ›</Link> : <span />}
      </nav>
    </div>
  );
}
