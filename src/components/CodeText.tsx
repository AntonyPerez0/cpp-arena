import { codeSpans } from "../lib/code-spans";

/**
 * Text with `code` spans, for anything that can hold text from a program, the compiler or a link.
 * It only makes text and <code> elements, so nothing in the text can become HTML or a link.
 * (Markdown.tsx passes HTML through: it is only for text written in this repository.)
 */
export default function CodeText({ text }: { text: string }) {
  return (
    <>
      {codeSpans(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : p.text))}
    </>
  );
}
