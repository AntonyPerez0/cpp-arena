import { useCallback, useEffect, useRef, useState } from "react";
import { CircleX, Info, Play } from "lucide-react";
import CodeEditor from "../components/CodeEditor";
import SymbolBar from "../components/SymbolBar";
import { DiagnosticList } from "../components/Results";
import MobileDataCard, { CompilerNote, useCompilerAutoload } from "../components/MobileDataCard";
import { useCompilerStatus } from "../components/CompilerBadge";
import { runOnly } from "../grader/grade";
import { MAX_SHARED_BYTES, packText, unpackText } from "../lib/pack";
import { Link } from "../lib/router";
import { reportProgramUrl } from "../lib/site";
import { titles, useTitle } from "../lib/title";

type Lang = "c" | "cpp";
type Saved = {
  lang: Lang;
  c: string;
  cpp: string;
  stdin: string;
  /** The share links of programs that came from one and haven't been edited since. Never saved (see save). */
  fromLink?: Partial<Record<Lang, string>>;
};

const EXAMPLES: Record<Lang, string> = {
  c: `#include <stdio.h>

int main(void) {
    char name[64];
    printf("What's your name? ");
    if (scanf("%63s", name) == 1) printf("\\nHello, %s!\\n", name);
    return 0;
}
`,
  cpp: `#include <iostream>
#include <string>
#include <vector>

int main() {
    std::vector<std::string> words{"compiled", "in", "your", "browser"};
    for (const auto& w : words) std::cout << w << ' ';
    std::cout << '\\n';
}
`,
};
const KEY = "cpp-arena-playground";
const BAD_LINK = "That share link is damaged, so the program couldn't be loaded.";
const TOO_BIG = "This program and its input are too big to share as a link.";

/** The link that opens a packed program (lib/pack.ts) here. */
const shareLink = (packed: string) => `${location.origin}${import.meta.env.BASE_URL}playground/#code=${packed}`;

function load(): Saved {
  const fresh: Saved = { lang: "cpp", c: EXAMPLES.c, cpp: EXAMPLES.cpp, stdin: "Ada" };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return s && (s.lang === "c" || s.lang === "cpp") ? { ...fresh, ...s } : fresh;
  } catch {
    return fresh;
  }
}

/** Saves the learner's own programs. One from a link isn't saved: theirs stays as it was until they edit it. */
function save({ fromLink, ...s }: Saved) {
  if (fromLink?.c || fromLink?.cpp) {
    const own = load();
    s = { lang: own.lang, stdin: own.stdin, c: fromLink.c ? own.c : s.c, cpp: fromLink.cpp ? own.cpp : s.cpp };
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode or full: the code just isn't remembered */
  }
}

type Result = Awaited<ReturnType<typeof runOnly>>;

export default function Playground() {
  useTitle(titles.playground());
  const [state, setState] = useState<Saved>(load);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState("");
  const [shared, setShared] = useState<string | null>(null);
  const [badLink, setBadLink] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const busyRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const compiler = useCompilerStatus();
  const askData = useCompilerAutoload(state.lang, boxRef);
  const code = state[state.lang];
  const sharedLink = state.fromLink?.[state.lang];

  const update = (patch: Partial<Saved>) =>
    setState((s) => {
      const next = { ...s, ...patch };
      save(next);
      return next;
    });
  /** The program changed: from here on it's the learner's own, whoever wrote the first version. */
  const setCode = (v: string) => {
    if (v === code) return;
    // The address stops naming the shared program, so a reload doesn't bring it back over this one.
    if (sharedLink && location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    update({ [state.lang]: v, fromLink: { ...state.fromLink, [state.lang]: undefined } });
  };

  // A shared link carries the program in the address: #code=<packed JSON>.
  useEffect(() => {
    const m = /^#code=(.+)$/.exec(location.hash);
    if (!m) return;
    unpackText(m[1], MAX_SHARED_BYTES)
      .then((json) => {
        const p = JSON.parse(json);
        const lang: Lang = p.lang;
        if (lang !== "c" && lang !== "cpp") throw new Error("not a program");
        setState((s) => ({ ...s, [lang]: String(p.code ?? ""), lang, stdin: String(p.stdin ?? ""), fromLink: { ...s.fromLink, [lang]: shareLink(m[1]) } }));
        setResult(null);
        setStatus("Loaded a shared program. C/C++ Arena didn't write or check it.");
      })
      .catch(() => {
        setBadLink(true);
        setStatus(BAD_LINK);
      });
  }, []);

  const run = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus("Running your program.");
    try {
      const r = await runOnly(state.lang, state[state.lang], state.stdin);
      setResult(r);
      setStatus(r.internalError ? "The compiler couldn't run." : !r.compiled ? "It didn't compile." : r.note ? "The program stopped with a problem." : "The program finished.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [state]);

  const share = async () => {
    let packed: string;
    try {
      packed = await packText(JSON.stringify({ lang: state.lang, code, stdin: state.stdin }), MAX_SHARED_BYTES);
    } catch {
      setShared(null);
      setShareFailed(true);
      setStatus(TOO_BIG);
      return;
    }
    setShareFailed(false);
    const url = shareLink(packed);
    setShared(url);
    try {
      if (navigator.share) {
        await navigator.share({ title: "My program on C/C++ Arena", url });
        setStatus("Shared.");
        return;
      }
    } catch {
      /* cancelled, or not allowed: fall back to copying */
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Link copied. Anyone who opens it sees this program.");
    } catch {
      setStatus("Copy the link below to share this program.");
    }
  };

  // A stable handler for the editor's Ctrl+Enter, so typing doesn't rebuild the editor's extensions.
  const runRef = useRef(run);
  runRef.current = run;
  const runFromEditor = useCallback(() => runRef.current(), []);

  const warnings = result?.compiled ? result.diagnostics.filter((d) => d.severity === "warning") : [];
  const out = result?.run ? result.run.stdout + (result.run.stderr ? (result.run.stdout && !result.run.stdout.endsWith("\n") ? "\n" : "") + result.run.stderr : "") : "";

  return (
    <div className="playground">
      <div className="page-head">
        <h1>Playground</h1>
        <p className="muted">
          Write any C or C++ program and run it here, compiled by real Clang in your browser. Your code stays in this browser; <b>Share</b> makes a link that carries it.
        </p>
      </div>

      {askData && <MobileDataCard lang={state.lang} what="Running your code" later="Or write your program now and run it on Wi-Fi. Pressing Run also starts the download." />}

      <fieldset className="radio-row">
        <legend>Language</legend>
        {(
          [
            ["c", "C (C17)"],
            ["cpp", "C++ (C++20)"],
          ] as [Lang, string][]
        ).map(([v, label]) => (
          <label key={v}>
            <input
              type="radio"
              name="pg-lang"
              value={v}
              checked={state.lang === v}
              onChange={() => {
                update({ lang: v });
                setResult(null);
              }}
            />{" "}
            {label}
          </label>
        ))}
      </fieldset>

      {badLink && <p className="shared-note">{BAD_LINK}</p>}

      <div className="workbench" ref={boxRef}>
        {sharedLink && (
          <p className="shared-note" id="pg-shared">
            <Info className="icon" aria-hidden="true" />
            <span>
              You opened a shared program. C/C++ Arena didn't write or check it, so read it before you run it, and don't type passwords or personal details into it. Your own saved program is kept until you edit this one.{" "}
              <Link to="/terms#shared">Terms and privacy</Link> · <a href={reportProgramUrl(sharedLink)}>Report this program</a>
            </span>
          </p>
        )}
        <CodeEditor
          key={state.lang}
          value={code}
          onChange={setCode}
          onRun={runFromEditor}
          diagnostics={result?.diagnostics}
          minHeight="320px"
          label={`Your ${state.lang === "c" ? "C" : "C++"} program`}
        />
        <SymbolBar container={boxRef} />
        <label className="lbl" htmlFor="pg-stdin">
          Input (what the program reads with {state.lang === "c" ? "scanf" : "std::cin"})
        </label>
        <textarea id="pg-stdin" className="stdin" rows={3} value={state.stdin} onChange={(e) => update({ stdin: e.target.value })} spellCheck={false} />
        <div className="actions">
          <button className="btn btn-primary" onClick={run} disabled={busy} aria-keyshortcuts="Control+Enter Meta+Enter">
            {busy ? (compiler.state !== "ready" ? "Waiting for compiler…" : "Running…") : (
              <>
                <Play className="icon" aria-hidden="true" /> Run <kbd aria-hidden="true">⌃↵</kbd>
              </>
            )}
          </button>
          <button className="btn" onClick={share}>
            Share
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              if (code === EXAMPLES[state.lang] || confirm("Replace your program with the example?")) {
                setCode(EXAMPLES[state.lang]);
                setResult(null);
              }
            }}
          >
            Example
          </button>
        </div>
        <CompilerNote lang={state.lang} hidden={askData} />
        {shareFailed && <p className="small">{TOO_BIG}</p>}
        {shared && (
          <p className="small">
            <label className="lbl" htmlFor="pg-link">
              Share link
            </label>
            <input id="pg-link" className="share-link" readOnly value={shared} onFocus={(e) => e.currentTarget.select()} />
          </p>
        )}
        <p className="visually-hidden" role="status" aria-live="polite">
          {status}
        </p>
        {result && (
          <section className="results" aria-label="Result">
            {result.internalError ? (
              <div className="banner banner-fail">The in-browser compiler couldn't run: {result.internalError}. Try again, or reload the page.</div>
            ) : !result.compiled ? (
              <>
                <div className="banner banner-fail">
                  <span>
                    <CircleX className="icon" aria-hidden="true" /> It didn't compile
                  </span>
                </div>
                <DiagnosticList diagnostics={result.diagnostics} raw={result.rawDiagnostics} />
              </>
            ) : (
              <>
                <h2 className="h3">Output</h2>
                <pre tabIndex={0} className="console">
                  {out || "(no output)"}
                </pre>
                {result.run?.truncated && <div className="t-note">Output was cut off after 64 KB.</div>}
                {result.note && <div className="t-note">{result.note}</div>}
                {warnings.length > 0 && (
                  <>
                    <h2 className="h3">Warnings</h2>
                    <DiagnosticList diagnostics={warnings} raw="" />
                  </>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
