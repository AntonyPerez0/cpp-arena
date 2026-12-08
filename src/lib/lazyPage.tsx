import { useReducer, type ComponentType } from "react";
import { useParams, type Params } from "react-router-dom";

type Needs = (params: Params) => Promise<unknown> | null;

export type LazyPage = ComponentType & {
  /** Start loading the page's code and data; resolves once it can render without waiting. */
  preload: (params: Params) => Promise<void>;
};

/**
 * A page whose code loads on demand, along with the content it needs (`needs` returns null once
 * that's loaded). It suspends until both are here, then renders synchronously. main.tsx preloads
 * the first page before the app starts, so the pre-rendered HTML stays until the page is ready.
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>, needs?: Needs): LazyPage {
  let Comp: ComponentType | null = null;
  let loading: Promise<void> | null = null;
  let failed = false;
  const loadComp = () =>
    (loading ??= load().then(
      (m) => void (Comp = m.default),
      (e) => {
        loading = null;
        throw e;
      },
    ));
  const wait = (params: Params): Promise<unknown> | null => {
    const data = needs?.(params) ?? null;
    if (Comp) return data;
    return data ? Promise.all([loadComp(), data]) : loadComp();
  };

  function Page() {
    const params = useParams();
    const [, retry] = useReducer((n: number) => n + 1, 0);
    if (failed) {
      return (
        <div className="card">
          <h1 className="h3">This page didn't load</h1>
          <p className="muted">Check your connection, then try again.</p>
          <button
            className="btn btn-primary"
            onClick={() => {
              failed = false;
              retry();
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    const w = wait(params);
    if (w) throw w.then(() => {}, () => void (failed = true));
    return Comp ? <Comp /> : null;
  }
  Page.preload = (params: Params) => (wait(params) ?? Promise.resolve()).then(() => {});
  return Page;
}
