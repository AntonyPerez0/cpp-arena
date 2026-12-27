// Unit tests of the code that handles text and programs from outside: compiler messages, links and
// the WASI runner. No browser and no build needed. Usage: npm run test:unit (Node 22.18 or later).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { code, codeSpans } from "../src/lib/code-spans.ts";
import { explain, parseDiagnostics } from "../src/grader/friendly.ts";
import { MAX_SHARED_BYTES, packText, unpackText } from "../src/lib/pack.ts";
import { CONTACT_EMAIL } from "../src/lib/page-titles.js";
import { reportProgramUrl } from "../src/lib/site.ts";
import { runWasi } from "../src/compiler/core.js";
import { lockDown } from "../src/compiler/lockdown.js";
import { inlineHashes, sitePolicy, withPolicy } from "./csp.mjs";

const SRC = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src");
const shown = (message) => codeSpans(explain(message)).map((p) => (p.code ? `[${p.text}]` : p.text)).join("");

// ---------------------------------------------------------------- compiler messages
test("ordinary explanations show the program's names as code", () => {
  assert.equal(shown("use of undeclared identifier 'cuont'"), "[cuont] hasn't been declared. Check the spelling (C/C++ is case-sensitive), declare it before use, or include the header that defines it.");
  assert.equal(shown("no viable conversion from 'std::vector<int>' to 'std::map<std::string, int &>'"), "A [std::vector<int>] can't be turned into a [std::map<std::string, int &>].");
  assert.equal(shown("'iostraem' file not found"), "There's no header called [iostraem]. Check the spelling (for example [<stdio.h>], [<iostream>]).");
  assert.equal(shown("no viable overloaded '&='"), "No [&=] operator works for these types. You may need to define it.");
  assert.equal(shown("expected '}'"), "A [{] was never closed. Count your braces: every [{] needs a matching [}].");
  assert.equal(shown("undefined symbol: area(double) "), "[area(double)] was declared but never defined (no function body). Did you write the body?");
});

// Text a program can put into a message, in the shapes that could end a code span or start markup.
const HOSTILE = [
  "a`<b id=x>`b",
  "``<b id=x>``",
  "`",
  "```",
  "x`` ` ``<i>y</i>",
  "<b id=x>",
  "</code><b id=x>",
  "&lt;b&gt;",
  "\\`<b id=x>\\`",
  "a` [click](javascript:void 0) `b",
  "a` ![x](https://example.com/x) `b",
  "a` <https://example.com> **b** `b",
  " ` ",
  "  ",
];
/** Messages that quote the program, for every rule in friendly.ts that repeats what it matched. */
const QUOTING = [
  (s) => `'${s}' file not found`,
  (s) => `use of undeclared identifier '${s}'`,
  (s) => `call to undeclared function '${s}'`,
  (s) => `implicit declaration of function '${s}'`,
  (s) => `unknown type name '${s}'`,
  (s) => `no member named '${s}' in '${s}'`,
  (s) => `no matching function for call to '${s}'`,
  (s) => `redefinition of '${s}'`,
  (s) => `invalid operands to binary expression ('${s}' and '${s}')`,
  (s) => `cannot initialize a variable of type '${s}' with an lvalue of type '${s}'`,
  (s) => `cannot assign to variable '${s}' with const-qualified type 'const int'`,
  (s) => `format specifies type '${s}' but the argument has type '${s}'`,
  (s) => `unused variable '${s}'`,
  (s) => `variable '${s}' is uninitialized when used here`,
  (s) => `undefined symbol: x${s}x`,
  (s) => `'${s}' is a private member of 'A'`,
  (s) => `no viable overloaded '${s}'`,
  (s) => `no viable conversion from '${s}' to '${s}'`,
];

test("every rule that repeats part of the program is covered here", () => {
  const rules = fs.readFileSync(path.join(SRC, "grader/friendly.ts"), "utf8").match(/^  \{ re: .*$/gm);
  assert.equal(rules.filter((r) => r.includes("code(m[")).length, QUOTING.length);
  // The only other captured text is a fixed word or a number.
  assert.deepEqual(rules.filter((r) => /\$\{m\[/.test(r)).map((r) => /re: \/(.*?)\//.exec(r)[1]), ["too (few|many) arguments to function call", "array index (\\-?\\d+) is past the end of the array"]);
});

test("text from the program stays inside its code span, in every message", () => {
  for (const s of HOSTILE)
    for (const message of QUOTING) {
      const said = explain(message(s));
      assert.ok(said, message(s));
      const plain = codeSpans(explain(message("name"))).filter((p) => !p.code).map((p) => p.text);
      const parts = codeSpans(said);
      assert.deepEqual(parts.filter((p) => !p.code).map((p) => p.text), plain, `${message(s)} -> ${said}`);
      assert.ok(parts.some((p) => p.code && p.text.includes(s)), `${message(s)} lost its text: ${said}`);
      // Even Markdown that passes HTML through would show it as code and nothing else.
      assert.deepEqual([...new Set(marked.parseInline(said, { async: false }).match(/<\/?[a-z][^>]*>/gi))].sort(), ["</code>", "<code>"], said);
    }
});

test("code() and codeSpans() agree, and unclosed backticks are plain text", () => {
  for (const s of HOSTILE) assert.deepEqual(codeSpans(`before ${code(s)} after`), [{ code: false, text: "before " }, { code: true, text: s }, { code: false, text: " after" }]);
  assert.deepEqual(codeSpans("a `b"), [{ code: false, text: "a `b" }]);
  assert.deepEqual(codeSpans("<b>x</b>"), [{ code: false, text: "<b>x</b>" }]);
  assert.deepEqual(codeSpans(""), []);
});

test("a compiler message about a hostile #include is still read, whole", () => {
  const [d] = parseDiagnostics("main.cpp:1:10: fatal error: 'a`<b id=x>`b' file not found", 5);
  assert.equal(d.line, 1);
  assert.ok(codeSpans(d.friendly).some((p) => p.code && p.text === "a`<b id=x>`b"));
});

test("HTML is only ever set from this repository's Markdown and the QR code", () => {
  const files = fs.readdirSync(SRC, { recursive: true }).filter((f) => /\.(tsx?|js)$/.test(f));
  const using = (re) => files.filter((f) => re.test(fs.readFileSync(path.join(SRC, f), "utf8"))).sort();
  assert.deepEqual(using(/dangerouslySetInnerHTML=|\.(inner|outer)HTML\s*=|insertAdjacentHTML|document\.write|createContextualFragment/), ["components/Markdown.tsx", "components/SyncPanel.tsx"]);
  // The components that show results and programs don't use the Markdown renderer at all.
  for (const f of ["components/Results.tsx", "components/CodeText.tsx", "pages/Playground.tsx"]) assert.ok(!using(/from "\.\.?\/(components\/)?Markdown"/).includes(f), f);
});

// ---------------------------------------------------------------- links
test("packed text comes back the same", async () => {
  const text = JSON.stringify({ lang: "cpp", code: "int main() { /* héllo ✓ */ }\n".repeat(2000), stdin: "" });
  assert.equal(await unpackText(await packText(text, MAX_SHARED_BYTES), MAX_SHARED_BYTES), text);
});

test("a link that unpacks to more than the limit is refused, and damaged ones too", async () => {
  const big = await packText("a".repeat(60_000_000), Infinity);
  assert.ok(big.length < 100_000);
  await assert.rejects(unpackText(big, MAX_SHARED_BYTES), /too big/);
  await assert.rejects(packText("a".repeat(MAX_SHARED_BYTES + 1), MAX_SHARED_BYTES), /too big/);
  assert.equal((await unpackText(await packText("a".repeat(MAX_SHARED_BYTES), MAX_SHARED_BYTES), MAX_SHARED_BYTES)).length, MAX_SHARED_BYTES);
  const good = await packText("hello, hello, hello", MAX_SHARED_BYTES);
  for (const bad of ["AAAA", "!!", good.slice(0, -4)]) await assert.rejects(unpackText(bad, MAX_SHARED_BYTES), undefined, bad);
});

test("the email about a shared program carries its link, encoded, unless the address would get too long", () => {
  const start = `mailto:${CONTACT_EMAIL}?subject=Report%20a%20shared%20program%20on%20C%2FC%2B%2B%20Arena&body=`;
  const body = (url) => {
    assert.ok(url.startsWith(start), url);
    assert.ok(url.length < 1900);
    assert.match(url.slice(start.length), /^[\w.!~*'()%-]+$/); // nothing that could start another field
    return decodeURIComponent(url.slice(start.length)).split("\r\n");
  };
  const questions = ["What does this program do that it shouldn't?", "", "Where did you find the link?", "", "The link:"];
  const link = (n) => "https://cpparena.com/playground/#code=" + "a".repeat(n);
  for (const l of [link(20), link(20) + "&cc=x@example.com?subject=x%0D%0A"]) assert.deepEqual(body(reportProgramUrl(l)), [...questions, l]);
  // The longest link that fits, and one more character.
  const room = 1899 - reportProgramUrl(link(0)).length;
  assert.deepEqual(body(reportProgramUrl(link(room))), [...questions, link(room)]);
  assert.deepEqual(body(reportProgramUrl(link(room + 1))), [...questions, "(please paste it here)"]);
});

// ---------------------------------------------------------------- the runner
/** A module that imports one function and exports a _start that returns (or calls it, with the argument 7). */
function moduleImporting(from, name, call = false) {
  const str = (s) => [s.length, ...Buffer.from(s)];
  const section = (id, bytes) => [id, bytes.length, ...bytes];
  return new WebAssembly.Module(
    new Uint8Array([
      0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
      ...section(1, [2, 0x60, 1, 0x7f, 0, 0x60, 0, 0]), // types: (i32) -> (), () -> ()
      ...section(2, [1, ...str(from), ...str(name), 0, 0]),
      ...section(3, [1, 1]),
      ...section(5, [1, 0, 1]),
      ...section(7, [2, ...str("_start"), 0, 1, ...str("memory"), 2, 0]),
      ...section(10, [1, ...(call ? [6, 0, 0x41, 7, 0x10, 0, 0x0b] : [2, 0, 0x0b])]),
    ]),
  );
}

test("programs link with the WASI functions", () => {
  const r = runWasi(moduleImporting("wasi_snapshot_preview1", "proc_exit", true), "");
  assert.deepEqual([r.exitCode, r.crash, r.stderr], [7, null, ""]);
});

test("a program that imports anything else isn't started", () => {
  for (const [from, name] of [["env", "system"], ["wasi_snapshot_preview1", "no_such_function"], ...Object.getOwnPropertyNames(Object.prototype).flatMap((n) => [["wasi_snapshot_preview1", n], [n, "proc_exit"]])]) {
    const r = runWasi(moduleImporting(from, name), "");
    assert.equal(r.crash, "unknown-import", `${from}.${name}`);
    assert.equal(r.exitCode, null);
    assert.match(r.stderr, /^The program wasn't started: it needs ".*", which isn't available here\.\n$/);
  }
});

test("lockDown takes the network, storage and other workers away, wherever they're defined", () => {
  const parent = { fetch() {}, caches: {}, performance: 1 };
  const scope = Object.create(parent, { indexedDB: { get: () => ({}), configurable: true }, Worker: { value: class {}, configurable: true, writable: true }, navigator: { value: {}, configurable: false, writable: true }, crypto: { value: 1 } });
  assert.deepEqual(lockDown(scope), []);
  for (const name of ["fetch", "caches", "indexedDB", "Worker", "navigator", "WebSocket"]) assert.equal(scope[name], undefined, name);
  assert.equal(parent.fetch, undefined);
  assert.deepEqual([scope.performance, scope.crypto], [1, 1]);
});

// ---------------------------------------------------------------- the page's policy
test("the Content-Security-Policy allows a page's own inline script by hash, and analytics only when asked", () => {
  const html = '<head>\n<meta charset="UTF-8" />\n<script>var a = 1;</script><script type="application/ld+json">{}</script></head>';
  assert.equal(inlineHashes(html).length, 1);
  const policy = sitePolicy(html);
  assert.ok(policy.includes(inlineHashes(html)[0]));
  assert.ok(!policy.includes("cloudflare") && !/script-src[^;]*'unsafe-(inline|eval)'/.test(policy));
  assert.ok(sitePolicy(html, { analytics: true }).includes("https://static.cloudflareinsights.com"));
  assert.ok(withPolicy(html, policy).indexOf("Content-Security-Policy") < withPolicy(html, policy).indexOf("<script"));
  assert.throws(() => withPolicy("<head></head>", policy));
});
