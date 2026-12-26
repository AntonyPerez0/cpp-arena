import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Markdown from "../components/Markdown";
import { TERMS_LEAD, TERMS_UPDATED, termsText } from "../lib/terms.js";
import { titles, useTitle } from "../lib/title";
import source from "./terms.md?raw";

const text = termsText(source, import.meta.env.BASE_URL);

/** Terms and privacy: the text is terms.md, which the pre-renderer uses too. */
export default function Terms() {
  useTitle(titles.terms());
  const { hash } = useLocation();
  // Links to a section, such as /terms/#privacy.
  useEffect(() => {
    if (hash.length > 1) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Terms and privacy</h1>
        <p className="muted">{TERMS_LEAD}</p>
        <p className="muted small">Last updated: {TERMS_UPDATED}.</p>
      </div>
      <Markdown text={text} className="card" />
    </div>
  );
}
