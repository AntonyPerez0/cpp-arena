import { useEffect, useState, type ComponentType } from "react";
import type { Props } from "./CodeMirrorEditor";

// CodeMirror is most of the code on the pages that have an editor, so it loads once the page
// has painted. Until then the code shows as plain text in a box the editor's size.
let Loaded: ComponentType<Props> | null = null;
let loading: Promise<ComponentType<Props>> | null = null;
function loadEditor() {
  return (loading ??= import("./CodeMirrorEditor").then(
    (m) => (Loaded = m.default),
    (e) => {
      loading = null;
      throw e;
    },
  ));
}

// One element per line, like CodeMirror's own: a single block holding the whole program would
// be the largest thing the app paints, and so become the page's LCP element at that moment.
function Placeholder({ value, minHeight = "260px" }: Pick<Props, "value" | "minHeight">) {
  return (
    <div className="editor">
      <div className="cm-editor editor-loading" style={{ minHeight }}>
        <div className="cm-scroller">
          <div className="editor-lines">
            {value.split("\n").map((line, i) => (
              <div key={i}>{line || "\u00a0"}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CodeEditor(props: Props) {
  const [Editor, setEditor] = useState(() => Loaded);
  useEffect(() => {
    if (Editor) return;
    let live = true;
    // After the next frame, so the page paints before the editor's code starts downloading.
    const frame = requestAnimationFrame(() =>
      setTimeout(() =>
        loadEditor().then(
          (C) => live && setEditor(() => C),
          () => {},
        ),
      ),
    );
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [Editor]);
  return Editor ? <Editor {...props} /> : <Placeholder value={props.value} minHeight={props.minHeight} />;
}
