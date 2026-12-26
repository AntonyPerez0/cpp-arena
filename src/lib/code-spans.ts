// Text with `code` spans, the one piece of Markdown the compiler explanations use. The spans
// follow Markdown's own rule: a run of N backticks is closed by the next run of exactly N.

/** `text` as a code span. A longer fence than any run of backticks inside, so the text can't close it. */
export function code(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  // Markdown drops one space from each side when both sides have one.
  const pad = /^`|`$/.test(text) || (/^ .* $/s.test(text) && text.trim() !== "") ? " " : "";
  return fence + pad + text + pad + fence;
}

/** Splits text into plain and code parts. Everything outside a code span is plain, whatever it looks like. */
export function codeSpans(text: string): { code: boolean; text: string }[] {
  const runs = [...text.matchAll(/`+/g)].map((m) => ({ at: m.index, length: m[0].length }));
  const out: { code: boolean; text: string }[] = [];
  let last = 0;
  for (let i = 0; i < runs.length; i++) {
    const open = runs[i];
    const j = runs.findIndex((r, k) => k > i && r.length === open.length);
    if (j < 0) continue;
    if (open.at > last) out.push({ code: false, text: text.slice(last, open.at) });
    const inner = text.slice(open.at + open.length, runs[j].at);
    out.push({ code: true, text: /^ .* $/s.test(inner) && inner.trim() !== "" ? inner.slice(1, -1) : inner });
    last = runs[j].at + runs[j].length;
    i = j;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}
