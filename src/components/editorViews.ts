import type { EditorView } from "@codemirror/view";

// The code editors on the page, by their text area, so code outside the editor (the symbol bar)
// can type into one without loading CodeMirror itself.
const views = new WeakMap<Element, EditorView>();

export function registerEditorView(view: EditorView) {
  views.set(view.contentDOM, view);
}

/** The editor whose text area is (or contains) this element. */
export function editorViewFor(el: Element): EditorView | null {
  const content = el.closest(".cm-content");
  return content ? (views.get(content) ?? null) : null;
}
