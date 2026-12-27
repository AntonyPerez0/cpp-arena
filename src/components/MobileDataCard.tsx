import { useEffect, useState, type RefObject } from "react";
import { compilerCached, downloadMegabytes, ensureCompiler, getCompilerStatus, onMobileData } from "../compiler/client";
import { getState, patchSettings, useStore } from "../state/store";
import { useCompilerStatus } from "./CompilerBadge";

/** The compiler download's size in MB for C and C++, once the manifest has loaded. */
export function useDownloadMegabytes() {
  const [mb, setMb] = useState<{ c: number; cpp: number } | null>(null);
  useEffect(() => {
    let live = true;
    downloadMegabytes().then((x) => live && setMb(x));
    return () => {
      live = false;
    };
  }, []);
  return mb;
}

/** Run `fn` once the browser is idle (after the page has loaded and painted). */
function whenIdle(fn: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(fn, { timeout: 4000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 1500);
  return () => clearTimeout(id);
}

/** What the learner does in the code area that shows they're about to run code. */
const INTENT = ["pointerdown", "keydown", "input"] as const;

/**
 * Loads the compiler when the page needs it, without spending the learner's data on page load:
 * - already saved in this browser: it starts once the page is idle (no download);
 * - on mobile data: nothing starts; returns true so the page asks first (show <MobileDataCard>);
 * - otherwise the download (about 27 MB) starts when the learner first types or clicks in `area`.
 * Pressing Run or Check always starts it too (compileAndRun, once the terms are accepted), and offline use is unaffected:
 * the compiler worker saves the toolchain in Cache Storage once it's been downloaded.
 */
export function useCompilerAutoload(lang: "c" | "cpp", area: RefObject<HTMLElement | null>) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    let live = true;
    let cleanup = () => {};
    const start = () => ensureCompiler({ warmCpp: lang === "cpp" });
    // Already loading or loaded: just make sure C++ gets its precompiled header.
    if (getCompilerStatus().state !== "idle") {
      start();
      return;
    }
    compilerCached().then((cached) => {
      if (!live) return;
      if (cached) {
        cleanup = whenIdle(start);
        return;
      }
      if (onMobileData() && !getState().settings.mobileData) {
        setAsk(true);
        return;
      }
      const el = area.current;
      if (!el) return;
      // Start after the event has been handled: the status change re-renders the page, and doing
      // that in the middle of an input event would reset the field before React reads it.
      const go = () => {
        cleanup();
        const t = setTimeout(start);
        cleanup = () => clearTimeout(t);
      };
      for (const e of INTENT) el.addEventListener(e, go, { capture: true, passive: true });
      cleanup = () => {
        for (const e of INTENT) el.removeEventListener(e, go, { capture: true });
      };
    });
    return () => {
      live = false;
      cleanup();
    };
  }, [lang, area]);
  return ask;
}

/**
 * Shown next to Run or Check until the compiler is ready: that it loads on first use (and its
 * size), or how far the download has got.
 */
export function CompilerNote({ lang, hidden }: { lang: "c" | "cpp"; hidden?: boolean }) {
  const compiler = useCompilerStatus();
  const mb = useDownloadMegabytes();
  if (hidden || compiler.state === "ready" || compiler.state === "error") return null;
  if (compiler.state === "loading") {
    const pct = compiler.stage === "compile" ? 100 : Math.floor((compiler.loaded / Math.max(compiler.total, 1)) * 100);
    return <p className="muted small compiler-note">{compiler.stage === "compile" ? "Starting the compiler…" : `Loading the compiler… ${pct}%`}</p>;
  }
  return (
    <p className="muted small compiler-note">
      The compiler loads when you start coding{mb ? ` (a one-time ${lang === "cpp" ? mb.cpp : mb.c} MB download, saved for offline use)` : ""}.{" "}
      <button type="button" className="linkish" onClick={() => ensureCompiler({ warmCpp: lang === "cpp" })}>
        Load it now
      </button>
    </p>
  );
}

/** "You're on mobile data": offers the one-time compiler download instead of starting it. */
export default function MobileDataCard({ lang, what, later }: { lang: "c" | "cpp"; what: string; later: string }) {
  const compiler = useCompilerStatus();
  const allow = useStore((s) => s.settings.mobileData);
  const mb = useDownloadMegabytes();
  if (compiler.state !== "idle") return null;
  return (
    <div className="card data-card">
      <p>
        <b>You're on mobile data.</b> {what} needs the compiler, a one-time download{mb ? ` of about ${lang === "cpp" ? mb.cpp : mb.c} MB` : ""}. After that it's saved on
        this device.
      </p>
      <div className="actions">
        <button className="btn btn-primary" onClick={() => ensureCompiler({ warmCpp: lang === "cpp" })}>
          Download compiler
        </button>
        <label className="small">
          <input type="checkbox" checked={allow} onChange={(e) => patchSettings({ mobileData: e.target.checked })} /> Always download on mobile data
        </label>
      </div>
      <p className="muted small">{later}</p>
    </div>
  );
}
