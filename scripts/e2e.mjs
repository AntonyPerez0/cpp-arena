// End-to-end smoke test in headless Chromium.
// Serves dist/ under a sub-path (like GitHub Pages) and drives the real UI:
// the compiler downloads, lessons pass and fail, deathmatch runs, projects check.
//
// Usage: npm run build && node scripts/e2e.mjs [--shots dir]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { loadContent } from "./load-content.mjs";
import { withSlash } from "../src/lib/trailing-slash.js";
import { CONTACT_EMAIL, fullTitle, titles } from "../src/lib/page-titles.js";
import { shownStdin } from "../src/grader/assemble.js";
import { AGREEMENT_KEY, TERMS_VERSION } from "../src/lib/agreement.ts";
import { inlineHashes } from "./csp.mjs";

const DIST = path.resolve("dist");
const PORT = Number(process.env.E2E_PORT ?? 4789);
const BASE_PATH = process.env.BASE_PATH ?? "/";
const BASE = `http://localhost:${PORT}${BASE_PATH}`;
const shotsIdx = process.argv.indexOf("--shots");
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!p.startsWith(BASE_PATH)) {
    res.writeHead(404).end();
    return;
  }
  p = p.slice(BASE_PATH.length - 1);
  // Like GitHub Pages: a directory serves its index.html, and unknown paths get 404.html.
  let f = path.join(DIST, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  let status = 200;
  if (!f.startsWith(DIST) || !fs.existsSync(f)) {
    f = path.join(DIST, "404.html");
    status = 404;
  }
  res.writeHead(status, { "Content-Type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT, "localhost", r));

const exe = process.env.CHROMIUM_PATH || (fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
// Use full Chromium (the "chromium" channel), the build real browsers are based on. Playwright's
// default headless shell crashes the tab on the out-of-bounds-crash test, which full Chromium
// (and Chrome) handle correctly by reporting the program's crash.
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: "chromium" });
// Deathmatch, the daily pick and choice order use Math.random. Seed it in every page so a run is
// repeatable: the same seed gives the same drills in the same order. E2E_SEED picks another sequence.
const SEED = Number(process.env.E2E_SEED ?? 1);
// Everything a page's Content-Security-Policy blocks in any of the tests; the last test expects none.
const cspBlocked = [];
const newContext = browser.newContext.bind(browser);
// The visitor in these tests has already accepted the terms, so running code doesn't ask first.
// `agreed: false` starts without that; the "agreement" tests check the question itself.
browser.newContext = async ({ agreed = true, ...opts } = {}) => {
  const ctx = await newContext(opts);
  if (agreed)
    await ctx.addInitScript(
      ([key, version]) => {
        try {
          localStorage.setItem(key, JSON.stringify({ version, date: "2026-12-27T00:00:00.000Z" }));
        } catch {
          /* a page without storage, such as about:blank */
        }
      },
      [AGREEMENT_KEY, TERMS_VERSION],
    );
  ctx.on("console", (m) => /Content Security Policy/i.test(m.text()) && cspBlocked.push(`${m.page()?.url().split("#")[0]}: ${m.text()}`));
  await ctx.addInitScript((seed) => {
    let a = seed >>> 0;
    Math.random = () => {
      // mulberry32
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, SEED);
  return ctx;
};
// Service workers are tested on their own below; elsewhere they'd only add caching to reason about.
const mainCtx = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: "block" });
const page = await mainCtx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));
let failures = 0;
const ok = (name) => console.log("  ✓", name);
const bad = (name, e) => {
  failures++;
  console.log("  ✗", name, "\n   ", String(e?.message ?? e).split("\n").slice(0, 6).join("\n    "));
};
async function test(name, fn) {
  try {
    await fn();
    ok(name);
  } catch (e) {
    bad(name, e);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "fail-" + name.replace(/\W+/g, "_") + ".png"), fullPage: true });
  }
}
const shot = async (name) => SHOTS && page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true });
const go = async (route) => {
  await page.goto("about:blank");
  await page.goto(BASE + route.replace(/^\//, ""));
  await page.waitForLoadState("domcontentloaded");
};
const setEditor = async (code) => {
  await page.locator(".cm-content").waitFor();
  await page.evaluate((c) => {
    const view = window.__cmView;
    if (!view) throw new Error("no editor view");
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: c } });
  }, code);
};
/** Replaces the program in another page's editor, in a language first picked there (if given). */
const setEditorIn = async (pg, code, lang) => {
  if (lang) await pg.getByLabel(lang).check();
  await pg.locator(".cm-content").waitFor();
  await pg.waitForTimeout(200); // switching languages makes a new editor
  await pg.evaluate((c) => window.__cmView.dispatch({ changes: { from: 0, to: window.__cmView.state.doc.length, insert: c } }), code);
};
const check = async (label = /^Check/) => {
  await page.getByRole("button", { name: label }).first().click();
  await page.waitForSelector(".results", { timeout: 240000 });
  await page.waitForFunction(() => !document.querySelector(".actions .btn-primary")?.hasAttribute("disabled"), null, { timeout: 240000 });
};

const content = loadContent();
/** A request for one of the compiler's big files (any ?v= query aside). */
const isToolchainFile = (u) => /\/toolchain\/.+\.(wasm|tar|pch)(\.gz)?$/.test(new URL(u).pathname);
/** The address of a module's nth step (1-based, today's order). */
const L = (moduleId, n) => {
  const m = content.modules.find((x) => x.id === moduleId);
  if (!m?.steps[n - 1]) throw new Error(`no step ${n} in ${moduleId}`);
  return `/learn/${moduleId}/${m.steps[n - 1].slug}`;
};

console.log(`e2e against ${BASE} (random seed ${SEED})`);
await test("home renders", async () => {
  await go("/");
  await page.getByText("writing real code").waitFor();
  await shot("home");
});

await test("fill step passes with the right answer (downloads compiler)", async () => {
  await go(L("c-hello", 1));
  const t0 = Date.now();
  await page.locator("input.blank").first().fill("printf");
  await check();
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
  console.log(`    first compile incl. toolchain download: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await page.getByText(/Challenge 1 of 3 complete/).waitFor();
  await shot("step-pass");
});

await test("a step's extra challenges: task card, tracker, and the step completes after the last one", async () => {
  const step = content.modules.find((m) => m.id === "c-hello").steps[0];
  // The task card shows the exact output the program must print.
  await page.locator(".task-card .task-count", { hasText: "Challenge 1 of 3" }).waitFor();
  await page.getByRole("button", { name: /Next challenge/ }).click();
  await page.locator(".task-card .task-count", { hasText: "Challenge 2 of 3" }).waitFor();
  await page.locator(".task-card .task-output", { hasText: step.more[0].tests[0].expect }).waitFor();
  const blanks = page.locator("input.blank");
  await blanks.nth(0).fill("printf");
  await blanks.nth(1).fill("return");
  await check();
  await page.getByText(/Challenge 2 of 3 complete/).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: /Next challenge/ }).click();
  await page.locator(".task-card .task-count", { hasText: "Challenge 3 of 3" }).waitFor();
  await setEditor(step.more[1].solution);
  await check();
  await page.getByText(/Step complete|unlocked/).waitFor({ timeout: 5000 });
  if ((await page.locator(".challenge-tab.challenge-done").count()) !== 3) throw new Error("not every challenge tab shows as done");
  await shot("step-challenges");
  // Going back to a finished challenge is practice and keeps the step done.
  await page.getByRole("button", { name: /Challenge 1/ }).click();
  await page.locator(".task-card .task-count", { hasText: "Challenge 1 of 3" }).waitFor();
});

await test("fill step fails with a wrong answer and shows expected vs got", async () => {
  await go(L("c-hello", 2));
  await page.locator("input.blank").first().fill("I am learning Python");
  const t0 = Date.now();
  await check();
  console.log(`    warm compile+run: ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  await page.locator(".t-fail").first().waitFor({ timeout: 5000 });
  await page.getByText("I am learning Python").first().waitFor();
  await page.locator(".blank-wrong").first().waitFor();
  await shot("step-fail");
});

await test("compile error shows friendly explanation and a hint", async () => {
  await go(L("c-hello", 5));
  await check();
  await page.locator(".banner", { hasText: "It didn't compile" }).waitFor({ timeout: 5000 });
  await page.getByText(/missing its semicolon/).first().waitFor();
  await page.getByRole("button", { name: /Hint \(1\// }).click();
  await page.locator(".hint").first().waitFor();
  await shot("compile-error");
});

await test("code step passes after writing the solution in the editor", async () => {
  await go(L("c-hello", 3));
  const step = content.modules.find((m) => m.id === "c-hello").steps[2];
  await setEditor(step.solution);
  await check();
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
});

await test("infinite loop is killed with a time-limit message", async () => {
  await go(L("c-hello", 3));
  await setEditor('#include <stdio.h>\nint main(void) {\n    while (1) { }\n    return 0;\n}\n');
  const t0 = Date.now();
  await check();
  await page.getByText(/Time limit exceeded/).first().waitFor({ timeout: 8000 });
  console.log(`    killed after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
});

await test("C++ exceptions: throw and catch work, an uncaught one is reported like std::terminate", async () => {
  const m = content.modules.find((x) => x.id === "cpp-errors");
  const i = m.steps.findIndex((st) => st.id === "cpp-errors-7");
  const sol = m.steps[i].solution;
  await go(L("cpp-errors", i + 1));
  await setEditor(sol);
  await check();
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 10000 });
  await setEditor(sol.replace('throw TransferError(where + "insufficient funds");', "throw 42;"));
  await check();
  await page.getByText(/terminate called after throwing an instance of 'int'/).first().waitFor({ timeout: 10000 });
});

await test("crash (null pointer) reports a friendly runtime error", async () => {
  await go(L("c-hello", 3));
  await setEditor('#include <stdio.h>\nint main(void) {\n    int *p = (int *)0x7fffffff;\n    printf("%d\\n", p[100000000]);\n    return 0;\n}\n');
  await check();
  await page.getByText(/Crash/).first().waitFor({ timeout: 8000 });
});

for (const m of content.modules.filter((m) => m.lang === "cpp").slice(0, 1)) {
  await test(`C++ step compiles with the precompiled STL header (${m.id})`, async () => {
    const i = m.steps.findIndex((s) => s.kind === "code");
    await go(L(m.id, i + 1));
    await setEditor(m.steps[i].solution);
    const t0 = Date.now();
    await check();
    await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
    console.log(`    first C++ compile (incl. PCH download): ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const t1 = Date.now();
    await check();
    console.log(`    warm C++ compile+run: ${((Date.now() - t1) / 1000).toFixed(2)}s`);
  });
  const hs = m.steps.findIndex((s) => s.mode === "harness");
  if (hs >= 0)
    await test(`C++ function step with hidden tests (${m.id} ${hs + 1})`, async () => {
      await go(L(m.id, hs + 1));
      await setEditor(m.steps[hs].seed);
      await check();
      await page.locator(".t-fail, .diag").first().waitFor({ timeout: 5000 });
      await setEditor(m.steps[hs].solution);
      await check();
      await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
      await shot("cpp-harness");
    });
}

await test("deathmatch: play reps until death, respawn", async () => {
  await go("/deathmatch");
  await page.getByRole("button", { name: /^Deathmatch/ }).click();
  let answered = 0;
  for (let k = 0; k < 12; k++) {
    await page.locator(".rep, .death").first().waitFor({ timeout: 10000 });
    if (await page.locator(".death").count()) break;
    // Answer every rep wrong on purpose, whatever its type, so the one life runs out.
    const id = await page.locator(".rep").first().getAttribute("data-drill");
    const d = content.drills.find((x) => x.id === id);
    if (!d) throw new Error("unknown drill id " + id);
    if (d.type === "compiles") await page.keyboard.press(d.answer === "yes" ? "n" : "y");
    else if (d.type === "predict") {
      await page.locator(".answer-input").fill("definitely wrong answer");
      await page.keyboard.press("Enter");
    } else if (d.type === "fill") {
      await page.locator("input.blank").fill("zzz");
      await page.keyboard.press("Enter");
    } else if (d.type === "bug") await page.locator("button.bugline").nth(+d.answer === 1 ? 1 : 0).click();
    else if (d.type === "choice") await page.locator(`.rep .choice[data-choice="${+d.answer === 1 ? 1 : 0}"]`).click();
    else if (d.type === "boss") await page.getByRole("button", { name: "Give up" }).click();
    else throw new Error("no wrong answer for drill type " + d.type);
    answered++;
    await page.waitForTimeout(150);
  }
  await page.locator(".death").waitFor({ timeout: 10000 });
  await page.getByText("ELIMINATED", { exact: true }).waitFor();
  await shot("deathmatch-dead");
  await page.keyboard.press("Enter");
  await page.locator(".rep").waitFor();
  await shot("deathmatch-rep");
  console.log(`    answered ${answered} rep(s) before dying`);
});

await test("deathmatch: every drill type answered correctly builds a streak (incl. boss reps)", async () => {
  await go("/deathmatch");
  const unlock = page.getByLabel("Unlock every topic");
  if (!(await unlock.isChecked())) await unlock.check();
  await page.getByRole("button", { name: /^Casual/ }).click();
  const seen = new Set();
  let kills = 0;
  for (let k = 0; k < 18; k++) {
    const rep = page.locator(".rep").first();
    await rep.waitFor({ timeout: 15000 });
    const id = await rep.getAttribute("data-drill");
    const d = content.drills.find((x) => x.id === id);
    if (!d) throw new Error("unknown drill id " + id);
    seen.add(d.type);
    if (d.type === "predict") {
      await page.locator(".answer-input").fill(d.answer.replace(/\n/g, " "));
      await page.keyboard.press("Enter");
    } else if (d.type === "fill") {
      await page.locator(".rep input.blank").fill(d.answer);
      await page.keyboard.press("Enter");
    } else if (d.type === "compiles") {
      await page.keyboard.press(d.answer === "yes" ? "y" : "n");
    } else if (d.type === "bug") {
      await page.locator(".bugline").nth(+d.answer - 1).click();
    } else if (d.type === "choice") {
      await page.locator(`.rep .choice[data-choice="${+d.answer - 1}"]`).click();
    } else if (d.type === "boss") {
      await setEditor(d.exercise.solution);
      const t0 = Date.now();
      await page.getByRole("button", { name: /^Fire/ }).click();
      await page.waitForFunction((prev) => document.querySelector(".rep")?.getAttribute("data-drill") !== prev, id, { timeout: 240000 });
      console.log(`    boss rep ${id} (${d.lang}) compiled+passed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
    kills++;
    if (await page.locator(".death").count()) throw new Error("died on drill " + id);
    await page.waitForTimeout(80);
  }
  const n = await page.locator(".hud-n").innerText();
  if (+n !== kills) throw new Error(`streak shows ${n}, expected ${kills}`);
  if (!seen.has("boss")) throw new Error("no boss rep appeared");
  console.log(`    streak ${n}, types seen: ${[...seen].join(", ")}`);
  await shot("deathmatch-streak");
});

await test("project milestone passes", async () => {
  const p = content.projects[0];
  await go(`/projects/${p.id}`);
  await setEditor(p.milestones[0].solution);
  await check(/^Check milestone/);
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: /Next milestone/ }).click();
  await page.getByText(/Milestone 2:/).waitFor();
  await shot("project");
});

await test("a step that reads files from the working folder passes (c-files 2)", async () => {
  await go(L("c-files", 2));
  const step = content.modules.find((m) => m.id === "c-files").steps[1];
  await setEditor(step.solution);
  await check();
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
});

await test("command-line arguments and exit codes are graded (c-program challenge)", async () => {
  const steps = content.modules.find((m) => m.id === "c-program").steps;
  const at = steps.findIndex((s) => s.id === "c-program-6");
  await go(L("c-program", at + 1));
  const step = steps[at];
  await setEditor(step.solution.replace("return status;", "return 0;"));
  await check();
  await page.getByText(/expects exit code 1/).first().waitFor({ timeout: 5000 });
  await setEditor(step.solution);
  await check();
  await page.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 5000 });
});

/** The labels and boxes shown under a failed test, e.g. { input: "7", expected: "Got 7", ... }. */
const failedTest = (name) =>
  page.locator(".tests > .t-fail", { has: page.locator(".t-name", { hasText: name }) }).first().evaluate((li) =>
    Object.fromEntries([...li.querySelectorAll(".t-detail .lbl")].map((l) => [l.textContent, l.nextElementSibling.textContent])),
  );

await test("a failed test on empty input says the input was empty (c-input-5, issue #43)", async () => {
  const at = content.modules.find((m) => m.id === "c-input").steps.findIndex((s) => s.id === "c-input-5");
  await go(L("c-input", at + 1));
  // scanf returns EOF (-1) on empty input, so "!= 0" wrongly counts it as a successful read.
  await setEditor('#include <stdio.h>\nint main(void) {\n    int n;\n    if (scanf("%d", &n) != 0) printf("Got %d\\n", n);\n    else printf("Not a number\\n");\n    return 0;\n}\n');
  await check();
  const shown = await failedTest("Test 3");
  if (shown.input !== "(nothing)" || shown.expected !== "Not a number") throw new Error("unexpected details: " + JSON.stringify(shown));
  await shot("empty-input-fail");
  // A test that does have input still shows it as is.
  await setEditor("int main(void) { return 0; }\n");
  await check();
  const first = await failedTest("Test 1");
  if (first.input?.trim() !== "7") throw new Error("unexpected details: " + JSON.stringify(first));
});

await test("failed tests that don't use stdin show no input box (no input, files, arguments, functions)", async () => {
  const nothing = "int main(void) { return 0; }\n";
  for (const [moduleId, id, name, code] of [
    ["c-hello", "c-hello-3", "Output", nothing],
    ["c-files", "c-files-2", "Test 1", nothing],
    ["c-program", "c-program-5", "Test 1", nothing],
    ["c-program", "c-program-5", "Test 2", nothing], // run with no arguments at all
    ["c-funcs", "c-funcs-2", "max3(1, 2, 3)", "int max3(int a, int b, int c) {\n    return a + b - c;\n}\n"],
  ]) {
    const at = content.modules.find((m) => m.id === moduleId).steps.findIndex((s) => s.id === id);
    await go(L(moduleId, at + 1));
    await setEditor(code);
    await check();
    const shown = await failedTest(name);
    if ("input" in shown || !("expected" in shown)) throw new Error(`${id} ${name}: unexpected details ${JSON.stringify(shown)}`);
  }
  // No lesson mixes stdin tests with file or argument tests yet, so check that rule directly.
  const typed = { stdin: "7\n" };
  for (const t of [{ stdin: "", args: ["x"] }, { stdin: "", files: { "a.txt": "" } }])
    if (shownStdin(t, [typed, t]) !== undefined) throw new Error("a test with only files or arguments counts as empty input");
});

await test("pro track pages render, and the starter pack downloads", async () => {
  await go("/pro");
  await page.getByText("Set up once").waitFor();
  const cmd = await page.locator(".copybox pre").innerText();
  if (!/curl -fsSL .*pro\/cpp-arena-pro\.tar\.gz \| tar -xz/.test(cmd)) throw new Error("unexpected import command: " + cmd);
  const res = await page.request.get(BASE + "pro/cpp-arena-pro.tar.gz");
  if (res.status() !== 200 || (await res.body()).length < 10000) throw new Error("starter pack missing: HTTP " + res.status());
  await page.locator(".project-card").first().click();
  await page.getByRole("heading", { name: "Compilers, linking and CMake" }).waitFor();
  await page.getByText("From source to program").waitFor();
  await page.locator(".pro-done input").check();
  await page.waitForTimeout(500); // progress is saved to localStorage after a short debounce
  await go("/pro");
  await page.getByText("1/12 projects passing").waitFor();
  await shot("pro");
});

await test("pro pages fit a phone screen (no sideways scrolling)", async () => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const hash of ["/pro", "/pro/toolchain", "/pro/performance", L("c-types", 1), "/visualize/list-push", "/visualize/class-object", "/topics/c-pointers", "/topics/bitwise-operators", "/daily", "/placement", "/certificate", "/profile"]) {
    await phone.goto(BASE + hash.replace(/^\//, ""));
    await phone.waitForSelector("#main h1", { timeout: 10000 });
    await phone.waitForTimeout(300);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) throw new Error(`${hash} is ${overflow}px wider than the screen`);
  }
  await phone.close();
});

await test("mobile layout renders the step page", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await go(L("c-hello", 3));
  await page.locator(".cm-content").waitFor();
  await shot("mobile-step");
  await go("/deathmatch");
  await shot("mobile-lobby");
  await page.setViewportSize({ width: 1360, height: 900 });
});

await test("playground: runs C and C++ with input, shows errors and crashes, and share links carry the code", async () => {
  await go("/playground");
  await page.getByRole("heading", { name: "Playground", level: 1 }).waitFor();
  await page.getByLabel("C (C17)").check();
  await setEditor('#include <stdio.h>\nint main(void) {\n    int a, b;\n    if (scanf("%d %d", &a, &b) == 2) printf("sum %d\\n", a + b);\n    return 0;\n}\n');
  await page.getByLabel(/^Input/).fill("20 22");
  await page.getByRole("button", { name: /^Run$/ }).click();
  await page.locator(".playground .console", { hasText: "sum 42" }).waitFor({ timeout: 60000 });
  await page.getByLabel("C++ (C++20)").check();
  await setEditor('#include <iostream>\nint main() { std::cout << "x" << y; }\n');
  await page.getByRole("button", { name: /^Run$/ }).click();
  await page.locator(".playground .banner", { hasText: "It didn't compile" }).waitFor({ timeout: 60000 });
  await setEditor('#include <stdexcept>\nint main() { throw std::logic_error("oops"); }\n');
  await page.getByRole("button", { name: /^Run$/ }).click();
  await page.getByText(/terminate called after throwing an instance of 'std::logic_error'/).first().waitFor({ timeout: 60000 });
  // Share, then open the link in a fresh browser: the program and input come along.
  await setEditor('#include <iostream>\n#include <string>\nint main() { std::string w; std::cin >> w; std::cout << "shared " << w << "\\n"; }\n');
  await page.getByLabel(/^Input/).fill("hello");
  await page.getByRole("button", { name: "Share" }).click();
  const link = await page.getByLabel("Share link").inputValue();
  if (!/\/playground\/#code=/.test(link)) throw new Error("unexpected share link " + link);
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(link.replace(/^https?:\/\/[^/]+\//, BASE));
  await pg.getByLabel(/^Input/).and(pg.locator("textarea")).waitFor();
  await pg.waitForFunction(() => document.querySelector("#pg-stdin")?.value === "hello", null, { timeout: 10000 });
  if (!(await pg.getByLabel("C++ (C++20)").isChecked())) throw new Error("shared link lost the language");
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".playground .console", { hasText: "shared hello" }).waitFor({ timeout: 240000 });
  await ctx.close();
});

/** The link the Share button would make for this program. */
const shareLink = async (program) => {
  const packed = Buffer.from(await new Response(new Blob([typeof program === "string" ? program : JSON.stringify(program)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  return `${BASE}playground/#code=${packed.toString("base64url")}`;
};
const NOTICE = /You opened a shared program\. C\/C\+\+ Arena didn't write or check it, so read it before you run it/;

await test("shared programs: text from the program never becomes HTML in the results", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  // Each marker sets a flag if it ever runs, and is an element if it's ever parsed as HTML.
  const img = "<img class=injected src=x onerror=window.__ran=1>";
  const call = (label) => `void f(void) __asm__("${label}");\nint main(void) { f(); }\n`;
  for (const [lang, source, want] of [
    ["c", `#include "a\`${img}\`b"\nint main(void) {}\n`, `a\`${img}\`b`],
    ["cpp", `#include <a\`\`${img.replaceAll(">", "")}\`\`b>\nint main() {}\n`, `a\`\`${img.replaceAll(">", "")}\`\`b`],
    ["c", `#include "\`</code></p>${img}"\nint main(void) {}\n`, `\`</code></p>${img}`],
    ["c", '#include "a` [x](javascript:window.__ran=1) `b"\nint main(void) {}\n', "a` [x](javascript:window.__ran=1) `b"],
    ["c", `#include "&lt;b&gt;"\nint main(void) {}\n`, "&lt;b&gt;"],
    ["c", call(`a\`${img}\`b`), `a\`${img}\`b`],
  ]) {
    await pg.goto("about:blank");
    await pg.goto(await shareLink({ lang, code: source, stdin: "" }));
    await pg.locator(".shared-note", { hasText: NOTICE }).waitFor();
    await pg.getByRole("button", { name: /^Run$/ }).click();
    await pg.locator(".playground .banner", { hasText: "It didn't compile" }).waitFor({ timeout: 240000 });
    const codes = await pg.locator(".diag-friendly code").allTextContents();
    if (!codes.includes(want)) throw new Error(`the explanation doesn't show ${want} as code: ${JSON.stringify(codes)}`);
    await pg.getByRole("button", { name: "Show full compiler output" }).click();
    await pg.waitForTimeout(200);
    const found = await pg.evaluate(() => ({ ran: window.__ran, made: [...document.querySelectorAll(".results *")].filter((e) => ["IMG", "A", "B", "SCRIPT", "IFRAME"].includes(e.tagName) || e.classList.contains("injected")).map((e) => e.outerHTML) }));
    if (found.ran || found.made.length) throw new Error(`${want} became HTML: ${JSON.stringify(found)}`);
  }
  // Ordinary messages read as before, types and headers included.
  await setEditorIn(pg, "#include <iostream>\n#include <vector>\nint main() { std::vector<int> v = 3 & 1 ? v : 2.5; const int k = 1; k = 2; return cuont; }\n", "C++ (C++20)");
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".diag-friendly", { hasText: "cuont hasn't been declared" }).waitFor({ timeout: 240000 });
  await setEditorIn(pg, "#include <iostraem>\nint main() {}\n", "C++ (C++20)");
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".diag-friendly", { hasText: "There's no header called iostraem. Check the spelling (for example <stdio.h>, <iostream>)." }).waitFor({ timeout: 60000 });
  await ctx.close();
});

await test("shared programs: the notice stays until the code is edited, and damaged or huge links say so", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block", colorScheme: "dark" });
  const pg = await ctx.newPage();
  const note = pg.locator(".shared-note", { hasText: NOTICE });
  await pg.goto(BASE + "playground/");
  await pg.locator(".cm-content").waitFor();
  if (await note.count()) throw new Error("the notice shows for the learner's own program");
  await setEditorIn(pg, "int main(void) { return 0; } // my own program\n", "C (C17)");
  await pg.goto("about:blank");
  const link = await shareLink({ lang: "c", code: '#include <stdio.h>\nint main(void) { char w[9] = ""; scanf("%8s", w); printf("got %s\\n", w); }\n', stdin: "one" });
  await pg.goto(link);
  await note.waitFor();
  if (!(await note.isVisible())) throw new Error("the notice isn't visible");
  if ((await note.getByRole("link", { name: "Terms and privacy" }).getAttribute("href")) !== `${BASE_PATH}terms/#shared`) throw new Error("the notice doesn't link to the terms");
  // The report is an email with the link in it, still the opened one after the input is edited.
  const checkReport = async (last) => {
    const mail = new URL(await note.getByRole("link", { name: "Report this program" }).getAttribute("href"));
    if (mail.protocol !== "mailto:" || mail.pathname !== CONTACT_EMAIL || mail.searchParams.get("subject") !== "Report a shared program on C/C++ Arena") throw new Error("unexpected report link " + mail);
    if (mail.searchParams.get("body").split("\r\n").pop() !== last) throw new Error(`the report doesn't end with ${last}: ${mail}`);
  };
  await checkReport(link);
  const res = await new AxeBuilder({ page: pg }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  if (res.violations.length) throw new Error("axe: " + res.violations.map((v) => `${v.id} at ${v.nodes[0].target.join(" ")}`).join(", "));
  // Editing the input, running it, another language and reloading the link don't make it the learner's own program.
  await pg.locator("#pg-stdin").fill("two");
  await note.waitFor();
  await checkReport(link);
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".playground .console", { hasText: "got two" }).waitFor({ timeout: 240000 });
  await note.waitFor();
  await pg.getByLabel("C++ (C++20)").check();
  await note.waitFor({ state: "detached" });
  if (await pg.getByRole("link", { name: "Report this program" }).count()) throw new Error("the learner's own program can be reported");
  await pg.getByLabel("C (C17)").check();
  await note.waitFor();
  await pg.reload();
  await note.waitFor();
  // The learner's own program is still there without the link.
  const own = await ctx.newPage();
  await own.goto(BASE + "playground/");
  await own.locator(".cm-content", { hasText: "my own program" }).waitFor();
  if (await own.locator(".shared-note").count()) throw new Error("the shared program replaced the learner's own");
  await own.close();
  // Editing the code does, also after a reload.
  await pg.locator(".cm-content").click();
  await pg.keyboard.type(" ");
  await note.waitFor({ state: "detached" });
  await pg.reload();
  await pg.locator(".cm-content").waitFor();
  if (await note.count()) throw new Error("the notice came back after the program was edited");
  if (/my own program/.test(await pg.locator(".cm-content").innerText())) throw new Error("the edited program wasn't saved");
  const mine = await pg.evaluate(() => localStorage.getItem("cpp-arena-playground"));
  // Damaged links, one for another site's program, and one that unpacks to 200 MB: a message, and the learner's program stays.
  for (const bad of [`${BASE}playground/#code=AAAA`, await shareLink({ lang: "java", code: "x" }), await shareLink("a".repeat(200_000_000))]) {
    await pg.goto("about:blank");
    await pg.goto(bad);
    await pg.locator(".shared-note", { hasText: "That share link is damaged, so the program couldn't be loaded." }).waitFor({ timeout: 15000 });
    if ((await pg.evaluate(() => localStorage.getItem("cpp-arena-playground"))) !== mine) throw new Error("a damaged link replaced the learner's program");
  }
  // A link too long for a mailto: address is left out of the report.
  await pg.goto("about:blank");
  await pg.goto(await shareLink({ lang: "c", code: "int main(void) {} // " + Array.from({ length: 1000 }, (_, i) => (i * 7919) % 100_003).join(" "), stdin: "" }));
  await note.waitFor();
  await checkReport("(please paste it here)");
  // A program too big to be opened from a link isn't made into one.
  await setEditorIn(pg, "/*" + "0123456789abcdef".repeat(70_000) + "*/\nint main(void) {}\n");
  await pg.getByRole("button", { name: "Share" }).click();
  await pg.locator("p.small", { hasText: "too big to share as a link" }).waitFor();
  if (await pg.getByLabel("Share link").count()) throw new Error("made a link anyway");
  await ctx.close();
});

await test("the runner: programs that import other functions aren't started, and its worker has no network or storage", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(await shareLink({ lang: "c", code: '__attribute__((import_module("env"), import_name("other"))) void other(void);\nint main(void) { other(); }\n', stdin: "" }));
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".t-note", { hasText: "The program wasn't started. It asks for a function this site doesn't provide" }).waitFor({ timeout: 240000 });
  await pg.locator(".playground .console", { hasText: 'it needs "env.other", which isn\'t available here' }).waitFor();
  const file = fs.readdirSync(path.join(DIST, "assets")).find((f) => /^runner\.worker-.*\.js$/.test(f));
  const started = pg.waitForEvent("worker");
  await pg.evaluate((url) => void (window.__runner = new Worker(url, { type: "module" })), `${BASE}assets/${file}`);
  const worker = await started;
  const left = await worker.evaluate(() =>
    ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts", "FontFace", "fonts", "indexedDB", "caches", "webkitRequestFileSystem", "Worker", "SharedWorker", "BroadcastChannel", "navigator"].filter((name) => {
      for (let o = self; o; o = Object.getPrototypeOf(o)) if (Object.getOwnPropertyDescriptor(o, name)?.get || Object.getOwnPropertyDescriptor(o, name)?.value !== undefined) return true;
      return typeof self[name] !== "undefined";
    }),
  );
  if (left.length) throw new Error("the runner's worker still has " + left.join(", "));
  await ctx.close();
});

await test("mobile data: the compiler downloads only after asking, then stays saved", async () => {
  // A fresh browser (nothing cached) that reports mobile data, like Chrome on Android does.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await ctx.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { type: "cellular", effectiveType: "4g", saveData: false, addEventListener() {} } }));
  const pg = await ctx.newPage();
  const wasm = [];
  pg.on("request", (r) => isToolchainFile(r.url()) && wasm.push(r.url()));
  await pg.goto(BASE + L("c-hello", 1).slice(1));
  await pg.getByText("You're on mobile data.").waitFor();
  await pg.waitForTimeout(1500);
  if (wasm.length) throw new Error("the compiler started downloading without asking: " + wasm[0]);
  await pg.getByRole("button", { name: "Download compiler" }).click();
  await pg.getByText("Compiler ready").first().waitFor({ timeout: 240000 });
  if (!wasm.length) throw new Error("the Download button didn't fetch the compiler");
  // Browsers that can unpack gzip download the compressed copies (about a third of the size).
  if (wasm.some((u) => !new URL(u).pathname.endsWith(".gz"))) throw new Error("fetched an uncompressed toolchain file: " + wasm.find((u) => !new URL(u).pathname.endsWith(".gz")));
  // Each file's address carries its content hash (toolchainUrl), so no HTTP cache can serve an old compiler.
  const hashes = JSON.parse(fs.readFileSync(path.join(DIST, "toolchain", "manifest.json"), "utf8")).hash;
  for (const u of wasm) {
    const url = new URL(u);
    const file = url.pathname.split("/").pop().replace(/\.gz$/, "");
    if (!hashes?.[file] || url.searchParams.get("v") !== hashes[file]) throw new Error(`${u} doesn't carry ?v=${hashes?.[file]}`);
  }
  // Saved in the browser now, so the next lesson loads it without asking (and without new downloads).
  wasm.length = 0;
  await pg.goto(BASE + L("c-hello", 2).slice(1));
  await pg.getByText("Compiler ready").first().waitFor({ timeout: 60000 });
  if (await pg.getByText("You're on mobile data.").count()) throw new Error("asked again although the compiler is saved");
  await ctx.close();
});

await test("the compiler isn't downloaded on page load, only once the learner starts on the code", async () => {
  // A fresh browser (nothing cached) on Wi-Fi: lessons and the playground load without the ~27 MB toolchain.
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  const wasm = [];
  pg.on("request", (r) => isToolchainFile(r.url()) && wasm.push(r.url()));
  for (const route of [L("c-hello", 1), L("cpp-basics", 1), "/playground"]) {
    await pg.goto(BASE + route.slice(1) + "/");
    await pg.locator(".compiler-note", { hasText: "The compiler loads when you start coding" }).waitFor();
    await pg.waitForLoadState("networkidle");
    await pg.waitForTimeout(2500);
    if (wasm.length) throw new Error(`${route} downloaded the compiler on load: ${wasm[0]}`);
  }
  // Typing in the code starts it, with its progress shown next to Run.
  await pg.locator(".cm-content").first().click();
  await pg.keyboard.press("End");
  await pg.getByText(/Loading the compiler|Starting the compiler/).first().waitFor({ timeout: 10000 });
  await pg.getByText("Compiler ready").first().waitFor({ timeout: 240000 });
  if (!wasm.length) throw new Error("starting to type didn't fetch the compiler");
  if (await pg.locator(".compiler-note").count()) throw new Error("the loading note stays after the compiler is ready");
  // Saved now: the next page starts it by itself (from the browser's cache, no download). The
  // playground is C++, so let its precompiled-header download finish before counting.
  await pg.waitForLoadState("networkidle");
  wasm.length = 0;
  await pg.goto(BASE + L("c-hello", 2).slice(1) + "/");
  await pg.getByText("Compiler ready").first().waitFor({ timeout: 60000 });
  const again = wasm.filter((u) => /\/(clang\.wasm|lld\.wasm|sysroot\.tar)/.test(u));
  if (again.length) throw new Error("downloaded the saved compiler again: " + again[0]);
  await ctx.close();
});

await test("pages load only the code and content they need, and keep the pre-rendered page until it's ready", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  const scripts = [];
  pg.on("request", (r) => r.url().endsWith(".js") && scripts.push(new URL(r.url()).pathname.split("/").pop()));
  // After the HTML has been parsed, the main content never empties and the loading fallback never shows.
  await ctx.addInitScript(() => {
    window.__blank = false;
    document.addEventListener("DOMContentLoaded", () => {
      new MutationObserver(() => {
        const t = document.querySelector("#main")?.innerText.trim() ?? "";
        if (!t || t === "Loading…") window.__blank = true;
      }).observe(document.body, { subtree: true, childList: true });
    });
  });
  const has = (name) => scripts.some((f) => f.startsWith(name + "-"));
  for (const [route, want, not] of [
    ["", ["Home"], ["CodeMirrorEditor", "drills", "projects", "topics", "StepPage"]],
    ["learn/", ["Learn"], ["CodeMirrorEditor", "drills", "Home"]],
    [L("c-hello", 3).slice(1) + "/", ["StepPage", "c-hello", "CodeMirrorEditor"], ["drills", "projects", "cpp-basics"]],
    ["topics/c-pointers/", ["topics"], ["CodeMirrorEditor", "drills"]],
  ]) {
    scripts.length = 0;
    await pg.goto(BASE + route);
    await pg.locator("#main h1").first().waitFor();
    await pg.waitForLoadState("networkidle");
    for (const w of want) if (!has(w)) throw new Error(`/${route} didn't load ${w}: ${scripts.join(", ")}`);
    for (const n of not) if (has(n)) throw new Error(`/${route} loaded ${n}, which it doesn't need`);
    if (await pg.evaluate(() => window.__blank)) throw new Error(`/${route} went blank before the app showed the page`);
  }
  await ctx.close();
});

await test("progress persisted in localStorage", async () => {
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem("cpp-arena-v1")));
  if (!s.steps["c-hello-1"]?.done) throw new Error("step 1 not saved as done");
});


// ---------------------------------------------------------------- new features
/** Answer whatever rep is showing correctly. */
async function answerRep(pg, drillList = content.drills) {
  const rep = pg.locator(".rep").first();
  await rep.waitFor({ timeout: 15000 });
  const id = await rep.getAttribute("data-drill");
  const d = drillList.find((x) => x.id === id) ?? content.drills.find((x) => x.id === id);
  if (!d) throw new Error("unknown drill id " + id);
  if (d.type === "predict") {
    await pg.locator(".answer-input").fill(d.answer.replace(/\n/g, " "));
    await pg.keyboard.press("Enter");
  } else if (d.type === "fill") {
    await pg.locator(".rep input.blank").fill(d.answer);
    await pg.keyboard.press("Enter");
  } else if (d.type === "compiles") {
    await pg.getByRole("button", { name: d.answer === "yes" ? /^Compiles/ : /^Compile error/ }).click();
  } else if (d.type === "bug") {
    await pg.locator(".bugline").nth(+d.answer - 1).click();
  } else if (d.type === "choice") {
    await pg.locator(`.choice[data-choice="${+d.answer - 1}"]`).click();
  } else throw new Error("can't answer " + d.type);
  return d;
}

await test("theme: the toggle switches to light and the choice is remembered", async () => {
  await go("/");
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  const after = before === "dark" ? "light" : "dark";
  await page.getByRole("button", { name: `Switch to ${after} theme` }).click();
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== after) throw new Error("theme did not change");
  await page.waitForTimeout(400);
  await go("/learn");
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== after) throw new Error("theme not remembered");
  await go("/profile");
  await page.getByLabel("Larger").check();
  const size = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  if (size < 19) throw new Error("text size did not grow: " + size);
  await page.getByLabel("Default").check();
  await page.getByLabel("Match my device").check();
  await page.waitForTimeout(400);
});

await test("symbol bar types into the editor and into blanks on a phone", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  const ph = await ctx.newPage();
  await ph.goto(BASE + L("c-hello", 3).slice(1));
  await ph.locator(".cm-content").click();
  await ph.keyboard.press("Control+End");
  await ph.getByRole("button", { name: "braces" }).tap();
  await ph.getByRole("button", { name: "semicolon" }).tap();
  const text = await ph.locator(".cm-content").innerText();
  if (!text.includes("{;}")) throw new Error("editor text doesn't end with {;}: " + JSON.stringify(text.slice(-20)));
  await ph.goto(BASE + L("c-hello", 1).slice(1));
  await ph.locator("input.blank").first().fill("printf");
  await ph.getByRole("button", { name: "parentheses" }).tap();
  const v = await ph.locator("input.blank").first().inputValue();
  if (v !== "printf()") throw new Error("blank holds " + v);
  // Each key's accessible name includes the text it shows, symbols too (WCAG 2.5.3, label in name).
  const keys = await ph.locator("button.symkey").evaluateAll((bs) => bs.map((b) => [b.textContent ?? "", b.getAttribute("aria-label") ?? ""]));
  if (keys.length < 10) throw new Error("only " + keys.length + " symbol keys");
  for (const [shown, name] of keys) if (!name.toLowerCase().includes(shown.trim().toLowerCase())) throw new Error(`symbol key "${shown}" is named "${name}"`);
  await ctx.close();
});

await test("report a problem opens a pre-filled GitHub issue", async () => {
  await go(L("c-pointers", 2));
  const link = page.getByRole("link", { name: /Report a problem/ }).first();
  await link.hover();
  const href = await link.getAttribute("href");
  const u = new URL(href);
  if (!/github\.com\/.+\/issues\/new$/.test(u.origin + u.pathname)) throw new Error("not an issue link: " + href);
  if (!u.searchParams.get("body").includes("c-pointers-2") || !u.searchParams.get("title").includes("Lesson step")) throw new Error("issue is not pre-filled");
});

await test("placement quiz: all right skips every tested module", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "placement");
  await pg.getByRole("button", { name: "Start the quiz" }).click();
  for (let i = 0; i < content.placement.length; i++) {
    await pg.getByRole("heading", { name: `Question ${i + 1} of ${content.placement.length}` }).waitFor();
    await answerRep(pg, content.placement);
  }
  await pg.getByRole("heading", { name: "Your starting point" }).waitFor();
  const last = content.modules.findIndex((m) => m.id === content.placement.at(-1).module);
  await pg.getByText(`You got ${content.placement.length} of ${content.placement.length}`).waitFor();
  await pg.getByRole("button", { name: /^Skip \d+ modules/ }).click();
  await pg.getByRole("link", { name: `Go to ${content.modules[last + 1].title}` }).click();
  await pg.waitForURL(new RegExp(`${L(content.modules[last + 1].id, 1)}/$`));
  await pg.waitForTimeout(300);
  const placed = await pg.evaluate(() => JSON.parse(localStorage.getItem("cpp-arena-v1")).placed.length);
  if (placed !== last + 1) throw new Error(`placed ${placed} modules, expected ${last + 1}`);
  await pg.goto(BASE + "learn");
  await pg.getByText("skipped by placement").first().waitFor();
  await ctx.close();
});

await test("daily challenge: answer it, see the streak, and it stays done", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "daily");
  await answerRep(pg);
  await pg.getByText("Solved", { exact: true }).waitFor();
  await pg.locator(".stat-n", { hasText: "1" }).waitFor();
  await pg.waitForTimeout(300);
  await pg.reload();
  await pg.getByText("Solved", { exact: true }).waitFor();
  await ctx.close();
});

await test("phone width: the longest drill of every type fits, in the daily challenge and in Deathmatch", async () => {
  const pool = content.drills.filter((d) => d.type !== "boss").sort((a, b) => a.id.localeCompare(b.id));
  const longest = (texts) => Math.max(...texts.map((t) => t.length));
  // Code is as wide as its longest line; a choice is as wide as its longest word.
  const width = (d) => longest(d.type === "choice" ? d.choices.join(" ").split(/\s+/) : d.display.split("\n"));
  const drills = ["bug", "predict", "fill", "compiles", "choice"].map((type) => pool.filter((d) => d.type === type).reduce((a, b) => (width(b) > width(a) ? b : a)));
  // The first date that gets this drill: the same pick as dailyDrill in src/pages/Daily.tsx.
  const dayOf = (drill) => {
    for (let t = Date.UTC(2027, 0, 1); ; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      let h = 2166136261;
      for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
      if (pool[h % pool.length] === drill) return day;
    }
  };
  const problems = [];
  for (const drill of drills) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: "block" });
    // Due for review and nothing else is, so a warm-up run shows exactly this drill.
    await ctx.addInitScript((id) => {
      localStorage.setItem("cpp-arena-v1", JSON.stringify({ version: 1, drills: { [id]: { box: 1, right: 0, wrong: 1, last: 0, due: 0 } }, settings: { sound: false, unlockAll: true } }));
    }, drill.id);
    const pg = await ctx.newPage();
    await pg.clock.setFixedTime(new Date(dayOf(drill) + "T12:00:00"));
    const fits = async (where) => {
      const extra = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (extra > 1) problems.push(`${where}, ${drill.type} drill ${drill.id}: ${extra}px wider than the screen`);
    };
    for (const route of ["daily/", "deathmatch/"]) {
      await pg.goto(BASE + route);
      if (route === "deathmatch/") await pg.getByRole("button", { name: /^Warm-up/ }).click();
      await pg.locator(`.rep[data-drill="${drill.id}"]`).waitFor({ timeout: 15000 });
      await fits(route);
      if (drill.type === "bug" && !(await pg.locator(".buglines").evaluate((e) => e.scrollWidth > e.clientWidth))) problems.push(`${route}: the long line in ${drill.id} can't be scrolled to`);
      if (drill.type === "predict") {
        await pg.locator(".answer-input").fill("9".repeat(80));
        await pg.keyboard.press("Enter");
        await pg.locator(".death").waitFor();
        await fits(route + " answered");
      }
    }
    await ctx.close();
  }
  if (problems.length) throw new Error(problems.join("\n"));
});

await test("interview prep: open to everyone, all question types answer correctly", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "deathmatch");
  await pg.getByRole("button", { name: "Try interview prep" }).click();
  const types = new Set();
  for (let k = 0; k < 14; k++) {
    await pg.locator(".rep-topic", { hasText: "Interview prep" }).waitFor();
    types.add((await answerRep(pg)).type);
    if (await pg.locator(".death").count()) throw new Error("a correct answer was marked wrong");
    await pg.waitForTimeout(80);
  }
  if (!types.has("choice")) throw new Error("no pick-one questions appeared: " + [...types]);
  const streak = await pg.locator(".hud-n").innerText();
  if (+streak !== 14) throw new Error("streak is " + streak);
  await ctx.close();
});

await test("visualizer: steps through a linked list with arrows and keyboard control", async () => {
  await go(L("c-lists", 2));
  await page.getByRole("link", { name: /Watch it run/ }).first().click();
  await page.getByRole("heading", { name: /Building a linked list/ }).waitFor();
  await page.locator(".vframe").first().waitFor();
  for (let i = 0; i < 20; i++) await page.getByRole("button", { name: "Next step" }).click();
  await page.locator(".viz-count", { hasText: "Step 21 of" }).waitFor();
  const arrows = await page.locator(".varrows path").count();
  const blocks = await page.locator(".vblock").count();
  if (arrows < 3 || blocks < 2) throw new Error(`expected arrows and heap blocks, got ${arrows} arrows, ${blocks} blocks`);
  await page.getByText(/points to heap block/).first().waitFor();
  await page.getByRole("button", { name: "Next step" }).focus();
  await page.keyboard.press("End");
  const last = await page.locator(".viz-count").innerText();
  const [, a, b] = last.match(/Step (\d+) of (\d+)/);
  if (a !== b) throw new Error("End key did not go to the last step: " + last);
  await page.getByText("sum = 6").first().waitFor();
  await shot("visualizer");
});

await test("topic pages render with their tested example output", async () => {
  await go("/topics");
  await page.getByRole("link", { name: "Pointers in C explained" }).click();
  await page.getByRole("heading", { name: "Pointers in C explained", level: 1 }).waitFor();
  const t = content.topics.find((x) => x.slug === "c-pointers");
  await page.locator("pre.console", { hasText: t.output.trim() }).waitFor();
  await page.getByRole("link", { name: /Lesson: Pointers/ }).waitFor();
});

await test("sync: a transfer link moves progress to a fresh browser", async () => {
  await go("/profile");
  await page.getByRole("button", { name: "Make a transfer link" }).click();
  const link = await page.getByRole("textbox", { name: "Transfer link" }).inputValue();
  if (!link.includes("/profile/#transfer=")) throw new Error("bad link " + link);
  await page.locator(".qr svg").waitFor();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(link);
  await pg.getByRole("button", { name: "Merge into this device" }).click();
  await pg.getByText(/Merged/).waitFor();
  await pg.waitForTimeout(300);
  const done = await pg.evaluate(() => JSON.parse(localStorage.getItem("cpp-arena-v1")).steps["c-hello-1"]?.done);
  if (!done) throw new Error("progress did not arrive");
  await ctx.close();
});

await test("sync: code in a transfer link is dropped, and huge or damaged links are refused", async () => {
  const pack = async (text) => Buffer.from(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()).toString("base64url");
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  const crafted = { version: 1, steps: { "c-hello-1": { done: true, hintsUsed: 0, code: "PLANTED", blanks: ["PLANTED"], parts: { 1: { done: true, hintsUsed: 0, code: "PLANTED" } } } }, projects: { calculator: { milestone: 1, completed: [0], code: "PLANTED" } } };
  await pg.goto(`${BASE}profile/#transfer=${await pack(JSON.stringify(crafted))}`);
  await pg.getByRole("button", { name: "Merge into this device" }).click();
  await pg.getByText(/Merged/).waitFor();
  await pg.waitForTimeout(300);
  const saved = await pg.evaluate(() => localStorage.getItem("cpp-arena-v1"));
  if (saved.includes("PLANTED")) throw new Error("the link's code was saved");
  const s = JSON.parse(saved);
  if (!s.steps["c-hello-1"].done || !s.steps["c-hello-1"].parts["1"].done || s.projects.calculator.completed.length !== 1) throw new Error("the link's progress was lost");
  for (const bad of ["AAAA", await pack(JSON.stringify({ version: 1, steps: {}, x: "a".repeat(100_000_000) }))]) {
    await pg.goto("about:blank");
    await pg.goto(`${BASE}profile/#transfer=${bad}`);
    await pg.getByText("That transfer link is damaged or incomplete.").waitFor({ timeout: 15000 });
  }
  await ctx.close();
});

await test("sync: a GitHub gist is created, loaded and merged (GitHub is mocked)", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const seen = [];
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  const remote = JSON.stringify({ version: 1, steps: { "c-hello-2": { done: true, hintsUsed: 0 } } });
  await ctx.route(/^https:\/\/(api\.github\.com|gist\.githubusercontent\.com)\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    seen.push(`${req.method()} ${url.host}${url.pathname}`);
    const json = (body) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    if (url.host !== "api.github.com") return route.fulfill({ status: 200, headers: cors, contentType: "text/plain", body: remote });
    if (url.pathname === "/gists" && req.method() === "GET") return json([{ id: "g1", files: { "cpp-arena-progress.json": {} } }]);
    if (req.method() === "GET") return json({ files: { "cpp-arena-progress.json": { truncated: true, raw_url: "https://gist.githubusercontent.com/raw/g1" } } });
    return json({ id: "g1" });
  });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "profile/");
  const field = pg.getByLabel("GitHub token with the gist permission");
  const advice = await pg.locator("#" + (await field.getAttribute("aria-describedby"))).innerText();
  if (!advice.startsWith("Don't turn on sync on a shared or public computer")) throw new Error("the token field's advice is: " + advice);
  await field.fill("not-a-real-token");
  await pg.getByRole("button", { name: "Connect" }).click();
  await pg.getByText("Saved to your secret gist.").first().waitFor({ timeout: 15000 });
  await pg.waitForTimeout(300);
  if (!(await pg.evaluate(() => JSON.parse(localStorage.getItem("cpp-arena-v1")).steps["c-hello-2"]?.done))) throw new Error("the gist's progress wasn't merged");
  for (const want of ["GET api.github.com/gists/g1", "GET gist.githubusercontent.com/raw/g1", "PATCH api.github.com/gists/g1"]) if (!seen.includes(want)) throw new Error(`no ${want}: ${seen.join(", ")}`);
  await ctx.close();
});

await test("certificate: appears when every step is done and its share link opens", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
  const steps = Object.fromEntries(content.modules.flatMap((m) => m.steps.map((s) => [s.id, { done: true, hintsUsed: 0, clean: true, doneAt: Date.UTC(2026, 8, 1) }])));
  await ctx.addInitScript((st) => {
    if (!localStorage.getItem("cpp-arena-v1")) localStorage.setItem("cpp-arena-v1", JSON.stringify({ version: 1, steps: st, projects: {}, drills: {}, settings: { certName: "Ada Lovelace" } }));
    // Keeps the text drawn on the share image.
    window.drawn = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      window.drawn.push(text);
      return fillText.call(this, text, ...rest);
    };
  }, steps);
  const pg = await ctx.newPage();
  await pg.goto(BASE + "certificate");
  await pg.locator(".cert-name", { hasText: "Ada Lovelace" }).waitFor();
  // The note is on the card, in its accessible name and on the share image.
  const note = "Made in the learner's own browser. Not verified, and not an accredited qualification.";
  const hasNote = async (p) => {
    await p.locator(".cert").getByText(note, { exact: true }).waitFor();
    if (!(await p.locator(".cert").getAttribute("aria-label")).endsWith(note)) throw new Error("the certificate's accessible name doesn't have the note");
  };
  await hasNote(pg);
  await pg.getByRole("button", { name: "Print or save as PDF" }).waitFor();
  const download = pg.waitForEvent("download");
  await pg.getByRole("button", { name: /Share image/ }).click();
  const file = await download;
  if (file.suggestedFilename() !== "cpparena-certificate-course.png") throw new Error("share image is " + file.suggestedFilename());
  const size = fs.statSync(await file.path()).size;
  if (size < 10000) throw new Error("share image is only " + size + " bytes");
  const drawn = (await pg.evaluate(() => window.drawn)).join(" ");
  if (!drawn.includes(note)) throw new Error("the share image doesn't have the note: " + drawn);
  await pg.getByRole("button", { name: "Copy link" }).click();
  const url = await pg.evaluate(() => navigator.clipboard.readText());
  if (!url.includes("/certificate/#view=")) throw new Error("bad share link " + url);
  const viewer = await browser.newContext({ serviceWorkers: "block" });
  const vp = await viewer.newPage();
  await vp.goto(url);
  await vp.locator(".cert-name", { hasText: "Ada Lovelace" }).waitFor();
  await vp.getByText(/can't be independently verified/).waitFor();
  await hasNote(vp);
  await viewer.close();
  await ctx.close();
});

await test("offline: after one visit, lessons open and programs run without a connection", async () => {
  // A fresh browser with the service worker on, and a single visit (no reload), like a learner's first.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "playground");
  await pg.evaluate(() => navigator.serviceWorker.ready);
  await pg.getByLabel("C (C17)").check();
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 240000 });
  await ctx.setOffline(true);
  // Pages this browser never opened: the saved app shows them.
  await pg.goto(BASE + L("c-hello", 1).slice(1));
  await pg.getByRole("heading", { name: "Your first program" }).waitFor();
  await pg.goto(BASE + "topics/recursion");
  await pg.getByRole("heading", { name: "Recursion explained", level: 1 }).waitFor();
  // The saved compiler starts without the network too.
  await pg.goto(BASE + "playground");
  await pg.getByRole("button", { name: /^Run$/ }).click();
  await pg.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 120000 });
  await ctx.close();
});

// ---------------------------------------------------------------- accessibility
// axe-core checks WCAG 2.2 A/AA rules (plus best practices) on every kind of page,
// including interactive states: results shown, a drill in progress, the death screen.
// The site follows the device's light or dark setting; these checks run in dark, and a later one forces light.
const a11yCtx = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: "block", colorScheme: "dark" });
await a11yCtx.addInitScript(() => {
  if (!localStorage.getItem("cpp-arena-v1"))
    localStorage.setItem("cpp-arena-v1", JSON.stringify({ version: 1, steps: {}, projects: {}, drills: {}, settings: { sound: false, unlockAll: true, topics: null, boss: false, keys: true } }));
});
const ap = await a11yCtx.newPage();
async function axe(label, pg = ap) {
  const r = await new AxeBuilder({ page: pg }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  if (r.violations.length) {
    throw new Error(
      `${label}: ` +
        r.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x) at ${v.nodes[0].target.join(" ")}: ${v.nodes[0].failureSummary?.split("\n")[1] ?? ""}`).join("\n"),
    );
  }
}
const apGo = async (route) => {
  await ap.goto(BASE + route.replace(/^\//, ""));
  await ap.locator("#main h1, #main .hero h1").first().waitFor({ timeout: 15000 });
};

await test("accessibility: every page type passes axe (WCAG 2.2 AA)", async () => {
  const routes = ["/", "/learn", L("c-hello", 1), L("c-memory", 7), L("c-files", 2), "/deathmatch", "/projects", "/projects/calculator", "/pro", "/pro/toolchain", "/pro/kvstore", "/profile", "/no-such-page", "/topics", "/topics/c-pointers", "/visualize", "/visualize/list-push", "/daily", "/placement", "/certificate", "/terms", "/playground"];
  const problems = [];
  for (const r of routes) {
    await apGo(r);
    await ap.waitForTimeout(300);
    try {
      await axe(r);
    } catch (e) {
      problems.push(e.message);
    }
  }
  if (problems.length) throw new Error(problems.join("\n"));
});

await test("accessibility: results, compile errors and hints pass axe", async () => {
  await apGo(L("c-hello", 2));
  await ap.locator("input.blank").first().fill("wrong");
  await ap.getByRole("button", { name: /^Check/ }).click();
  await ap.locator(".t-fail").first().waitFor({ timeout: 240000 });
  await ap.getByRole("button", { name: /Hint/ }).click();
  await axe("failed fill step");
  const status = await ap.locator('[role="status"]').first().textContent();
  if (!/tests? failed/.test(status ?? "")) throw new Error("results were not announced: " + status);
  await apGo(L("c-hello", 5));
  await ap.getByRole("button", { name: /^Check/ }).click();
  await ap.locator(".banner", { hasText: "It didn't compile" }).waitFor({ timeout: 60000 });
  await axe("compile error");
});

await test("accessibility: deathmatch reps and the death screen pass axe", async () => {
  await apGo("/deathmatch");
  await axe("lobby");
  await ap.getByRole("button", { name: /^Casual/ }).click();
  const seen = new Set();
  for (let k = 0; k < 30 && seen.size < 4; k++) {
    await ap.locator(".rep, .death").first().waitFor({ timeout: 10000 });
    if (await ap.locator(".death").count()) {
      await ap.waitForTimeout(400);
      await axe("review screen");
      await ap.getByRole("button", { name: /Continue|Respawn/ }).click();
      continue;
    }
    const type = (await ap.locator(".rep").getAttribute("class")).match(/rep-(\w+)/)[1];
    if (!seen.has(type)) {
      seen.add(type);
      await ap.waitForTimeout(400); // let the rep's fade-in finish so contrast is measured at full opacity
      await axe("rep " + type);
    }
    if (type === "compiles") await ap.getByRole("button", { name: /Compiles/ }).click();
    else if (type === "predict") {
      await ap.getByRole("textbox", { name: /What does it print/ }).fill("x");
      await ap.keyboard.press("Enter");
    } else if (type === "fill") {
      await ap.locator("input.blank").fill("zzz");
      await ap.keyboard.press("Enter");
    } else if (type === "bug") await ap.getByRole("button", { name: /^Line \d+:/ }).first().click();
    else if (type === "choice") await ap.locator(".rep .choice").first().click();
    else break;
    await ap.waitForTimeout(150);
  }
  if (seen.size < 3) throw new Error("only saw rep types: " + [...seen].join(", "));
});

await test("phone width: pages fit the screen and pass axe", async () => {
  // At 360px wide, tables and code blocks scroll inside the page, never the page itself,
  // and whatever scrolls must be reachable with the keyboard.
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: "block", colorScheme: "dark" });
  await phone.addInitScript(() => {
    if (!localStorage.getItem("cpp-arena-v1"))
      localStorage.setItem("cpp-arena-v1", JSON.stringify({ version: 1, steps: {}, projects: {}, drills: {}, settings: { sound: false, unlockAll: true, topics: null, boss: false, keys: true } }));
  });
  const pp = await phone.newPage();
  const routes = ["/", "/learn", L("c-pointers", 5), L("cpp-basics", 7), L("dsa-dp", 6), "/deathmatch", "/projects/calculator", "/pro/performance", "/topics/std-map", "/visualize/list-push", "/profile", "/next", "/topics/memory-ordering", "/playground", "/terms"];
  const problems = [];
  for (const r of routes) {
    await pp.goto(BASE + r.replace(/^\//, ""));
    const h1 = pp.locator("#main h1").first();
    await h1.waitFor({ timeout: 15000 });
    if (!(await h1.textContent())?.trim()) problems.push(`${r}: empty h1`);
    await pp.waitForTimeout(300);
    const extra = await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (extra > 1) problems.push(`${r}: page scrolls sideways by ${extra}px`);
    const res = await new AxeBuilder({ page: pp }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    for (const v of res.violations) problems.push(`${r}: ${v.id} (${v.nodes.length}x) at ${v.nodes[0].target.join(" ")}`);
  }
  await phone.close();
  if (problems.length) throw new Error(problems.join("\n"));
});


await test("accessibility: the light theme and new pages pass axe", async () => {
  await ap.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("cpp-arena-v1"));
    s.settings.theme = "light";
    localStorage.setItem("cpp-arena-v1", JSON.stringify(s));
  });
  const problems = [];
  for (const r of ["/", "/learn", L("c-lists", 2), "/deathmatch", "/profile", "/topics/c-pointers", "/visualize/list-push", "/daily", "/placement", "/certificate"]) {
    await apGo(r);
    await ap.waitForTimeout(400);
    if ((await ap.evaluate(() => document.documentElement.dataset.theme)) !== "light") problems.push(r + ": not in the light theme");
    try {
      await axe("light " + r);
    } catch (e) {
      problems.push(e.message);
    }
  }
  await apGo(L("c-hello", 2));
  await ap.locator("input.blank").first().fill("wrong");
  await ap.getByRole("button", { name: /^Check/ }).click();
  await ap.locator(".t-fail").first().waitFor({ timeout: 240000 });
  await ap.waitForTimeout(400);
  try {
    await axe("light failed step");
  } catch (e) {
    problems.push(e.message);
  }
  await apGo("/visualize/virtual-dispatch");
  for (let i = 0; i < 4; i++) await ap.getByRole("button", { name: "Next step" }).click();
  try {
    await axe("light visualizer mid-run");
  } catch (e) {
    problems.push(e.message);
  }
  await apGo("/deathmatch");
  await ap.getByRole("button", { name: /^Interview prep/ }).click();
  await ap.locator(".rep").waitFor();
  await ap.waitForTimeout(400);
  try {
    await axe("light interview rep");
  } catch (e) {
    problems.push(e.message);
  }
  await ap.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("cpp-arena-v1"));
    s.settings.theme = "dark";
    localStorage.setItem("cpp-arena-v1", JSON.stringify(s));
  });
  if (problems.length) throw new Error(problems.join("\n"));
});

// ---------------------------------------------------------------- the agreement before the first run
// Every other test starts with the terms accepted (see newContext above). These start without.
const PROGRESS = "cpp-arena-v1";
/** A new visitor's browser. The page records every message it posts to a worker, so tests can tell whether a program was sent. */
async function newVisitor(opts = {}, progress) {
  const ctx = await browser.newContext({ agreed: false, serviceWorkers: "block", ...opts });
  await ctx.addInitScript(
    ([key, p]) => {
      const post = Worker.prototype.postMessage;
      window.__sent = [];
      Worker.prototype.postMessage = function (m, ...rest) {
        window.__sent.push(m?.type ?? (m?.wasm ? "run" : "other"));
        return post.call(this, m, ...rest);
      };
      try {
        if (p && !localStorage.getItem(key)) localStorage.setItem(key, p);
      } catch {
        /* about:blank, or storage blocked by the test */
      }
    },
    [PROGRESS, progress && JSON.stringify(progress)],
  );
  const pg = await ctx.newPage();
  const crashes = [];
  pg.on("pageerror", (e) => crashes.push(e.message));
  const dialog = pg.getByRole("dialog", { name: "Before you run code" });
  return {
    ctx,
    pg,
    dialog,
    agree: dialog.getByRole("button", { name: "I agree" }),
    notNow: dialog.getByRole("button", { name: "Not now" }),
    /** How many programs were compiled and how many were run since the page loaded. */
    programs: () => pg.evaluate(() => ["compile", "run"].map((t) => window.__sent.filter((x) => x === t).length).join(" compiled, ") + " run"),
    saved: () => pg.evaluate((k) => localStorage.getItem(k), PROGRESS),
    close: async () => {
      await ctx.close();
      if (crashes.length) throw new Error("page errors: " + crashes.join("; "));
    },
  };
}
const NOTHING = "0 compiled, 0 run";
const ONCE = "1 compiled, 1 run";
const same = (got, want, what) => {
  if (got !== want) throw new Error(`${what}: ${got}, expected ${want}`);
};

const HELLO_C = '#include <stdio.h>\nint main(void) { puts("it ran"); return 0; }\n';
const firstCode = content.modules.find((m) => m.id === "c-hello").steps[2];
const RUNS = [
  {
    name: "a lesson's Check button (fill in the blanks)",
    route: L("c-hello", 2),
    prepare: (v) => v.pg.locator("input.blank").first().fill("wrong on purpose"),
    run: (v) => v.pg.getByRole("button", { name: /^Check/ }).click(),
    result: (v) => v.pg.locator(".t-fail").first(),
  },
  {
    name: "Ctrl+Enter in a lesson's editor",
    route: L("c-hello", 3),
    prepare: (v) => setEditorIn(v.pg, firstCode.solution),
    run: async (v) => {
      await v.pg.locator(".cm-content").focus();
      await v.pg.keyboard.press("Control+Enter");
    },
    // Any result: once this step's first challenge is done, a reload opens the next one.
    result: (v) => v.pg.locator(".results"),
  },
  {
    name: "a lesson's Run with my input",
    route: L("c-hello", 3),
    prepare: async (v) => {
      await setEditorIn(v.pg, HELLO_C);
      await v.pg.getByRole("button", { name: "Run with my input" }).click();
    },
    run: (v) => v.pg.getByRole("button", { name: "Run", exact: true }).click(),
    result: (v) => v.pg.locator(".freerun .console", { hasText: "it ran" }),
  },
  {
    name: "a project's Check milestone",
    route: `/projects/${content.projects[0].id}`,
    prepare: (v) => setEditorIn(v.pg, content.projects[0].milestones[0].solution),
    run: (v) => v.pg.getByRole("button", { name: /^Check milestone/ }).click(),
    result: (v) => v.pg.locator(".banner", { hasText: "All tests passed" }),
  },
  {
    name: "the Playground",
    route: "/playground",
    prepare: (v) => setEditorIn(v.pg, HELLO_C, "C (C17)"),
    run: (v) => v.pg.getByRole("button", { name: /^Run$/ }).click(),
    result: (v) => v.pg.locator(".playground .console", { hasText: "it ran" }),
  },
  {
    name: "a shared program's link",
    route: async () => (await shareLink({ lang: "c", code: HELLO_C, stdin: "" })).slice(BASE.length - 1),
    prepare: (v) => v.pg.locator(".shared-note", { hasText: NOTICE }).waitFor(),
    run: (v) => v.pg.getByRole("button", { name: /^Run$/ }).click(),
    result: (v) => v.pg.locator(".playground .console", { hasText: "it ran" }),
  },
];
for (const r of RUNS)
  await test(`agreement: ${r.name} asks before the first run, once`, async () => {
    const v = await newVisitor();
    const url = BASE + (typeof r.route === "string" ? r.route : await r.route()).slice(1);
    await v.pg.goto(url);
    await r.prepare(v);
    await v.pg.waitForTimeout(400); // progress is saved after a short debounce
    if (await v.dialog.count()) throw new Error("asked before anything was run");
    const before = await v.saved();
    const button = v.pg.locator(".actions .btn-primary").first();
    const label = await button.innerText();
    const nothingStarted = async (when) => {
      await v.pg.waitForTimeout(400);
      same(await v.programs(), NOTHING, when);
      same(await v.saved(), before, `${when}, saved progress`);
      same(await button.innerText(), label, `${when}, the button says`);
      if (await button.isDisabled()) throw new Error(`${when}, the button is disabled`);
      if (await v.pg.locator(".results, .banner").count()) throw new Error(`${when}, a result is shown`);
      const status = await v.pg.locator("#main [role=status]").allInnerTexts();
      if (status.some((t) => /running|checking/i.test(t))) throw new Error(`${when}, the page says: ${status}`);
    };
    // "Not now" and Escape: nothing ran, nothing changed, and the next attempt asks again. More often
    // than the 3 tries that unlock the solution, so a cancelled run would show if it counted as one.
    for (const [say, no] of [["Not now", () => v.notNow.click()], ["Escape", () => v.pg.keyboard.press("Escape")], ["Not now", () => v.notNow.click()], ["Escape", () => v.pg.keyboard.press("Escape")]]) {
      await r.run(v);
      await v.dialog.waitFor();
      await nothingStarted("with the question open");
      await no();
      await v.dialog.waitFor({ state: "hidden" });
      await nothingStarted("after " + say);
    }
    if (await v.pg.getByRole("button", { name: "Show solution" }).count()) throw new Error("cancelled runs counted as tries");
    // "I agree" runs what was asked for, without a second click.
    await r.run(v);
    await v.agree.click();
    await r.result(v).waitFor({ timeout: 240000 });
    same(await v.programs(), ONCE, "after I agree");
    await r.run(v);
    await v.pg.waitForFunction(() => window.__sent.filter((x) => x === "run").length === 2, null, { timeout: 60000 });
    if (await v.dialog.count()) throw new Error("asked again on the same page");
    // Not after a reload either.
    await v.pg.waitForTimeout(400);
    await v.pg.goto("about:blank");
    await v.pg.goto(url);
    await r.prepare(v);
    await r.run(v);
    await r.result(v).waitFor({ timeout: 240000 });
    if (await v.dialog.count()) throw new Error("asked again after a reload");
    await v.close();
  });

await test("agreement: in Deathmatch only the boss rep asks; a no costs nothing and the clock waits", async () => {
  const v = await newVisitor({}, { version: 1, settings: { sound: false, unlockAll: true } });
  await v.pg.goto(BASE + "deathmatch/");
  await v.pg.getByRole("button", { name: /^Casual/ }).click();
  // The boss rep's time starts as soon as the rep before it is answered, so this clock starts before that answer.
  let started = 0;
  for (let k = 0; k < 7; k++) {
    started = Date.now();
    await answerRep(v.pg);
    await v.pg.waitForTimeout(80);
  }
  const id = await v.pg.locator(".rep-boss").getAttribute("data-drill");
  await setEditorIn(v.pg, content.drills.find((d) => d.id === id).exercise.solution);
  await v.pg.waitForTimeout(300);
  const state = async () => `${await v.saved()} ${await v.pg.locator(".hud").innerText()} ${await v.pg.locator(".boss-banner").innerText()} ${await v.pg.locator(".rep-boss .btn-primary").innerText()}`;
  const before = await state();
  let held = 0;
  for (const no of [() => v.notNow.click(), () => v.pg.keyboard.press("Escape")]) {
    await v.pg.getByRole("button", { name: /^Fire/ }).click();
    await v.dialog.waitFor();
    const t = Date.now();
    await v.pg.waitForTimeout(2500);
    held += Date.now() - t;
    same(await v.programs(), NOTHING, "with the question open");
    await no();
    await v.dialog.waitFor({ state: "hidden" });
    await v.pg.waitForTimeout(400);
    // Escape closed the question only: it also leaves a run when no question is open.
    same(await state(), before, "after a no, the run");
  }
  await v.pg.getByRole("button", { name: /^Fire/ }).click();
  await v.agree.click();
  await v.pg.waitForFunction(() => document.querySelector(".hud-n")?.textContent === "8", null, { timeout: 240000 });
  const total = Date.now() - started;
  const shown = parseFloat(await v.pg.locator(".kf-time").first().innerText()) * 1000;
  if (shown > total - held + 100) throw new Error(`the boss rep's time is ${shown} ms, with the question open for ${held} of ${total} ms`);
  same(await v.programs(), ONCE, "after I agree");
  await v.close();
});

await test("agreement: lessons, quick drills and the daily challenge never ask", async () => {
  const v = await newVisitor();
  for (const route of ["", "learn/", L("c-hello", 1).slice(1) + "/", "visualize/list-push/", "topics/c-pointers/", "playground/"]) {
    await v.pg.goto(BASE + route);
    await v.pg.locator("#main h1").first().waitFor();
    await v.pg.waitForTimeout(300);
    if (await v.dialog.count()) throw new Error(`/${route} asked on page load`);
  }
  await v.pg.goto(BASE + "daily/");
  await answerRep(v.pg);
  await v.pg.getByText("Solved", { exact: true }).waitFor();
  if (await v.dialog.count()) throw new Error("the daily challenge asked, and it runs nothing");
  same(await v.programs(), NOTHING, "the daily challenge");
  await v.close();
});

await test("agreement: quick clicks and held keys give one dialog, no accidental yes, and one run", async () => {
  const v = await newVisitor();
  await v.pg.goto(BASE + "playground/");
  await setEditorIn(v.pg, HELLO_C, "C (C17)");
  await v.pg.getByRole("button", { name: /^Run$/ }).dblclick();
  await v.dialog.waitFor();
  // The second click of a double click, when it lands on "I agree".
  const box = await v.agree.boundingBox();
  await v.pg.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await v.pg.mouse.down({ clickCount: 2 });
  await v.pg.mouse.up({ clickCount: 2 });
  await v.pg.waitForTimeout(300);
  if (!(await v.dialog.isVisible())) throw new Error("a double click on Run answered the question");
  same(await v.programs(), NOTHING, "after a double click");
  await v.notNow.click();
  // Ctrl+Enter held down repeats Enter: that isn't an answer either.
  await v.pg.locator(".cm-content").focus();
  await v.pg.keyboard.down("Control");
  for (let i = 0; i < 5; i++) await v.pg.keyboard.down("Enter");
  await v.pg.keyboard.up("Enter");
  await v.pg.keyboard.up("Control");
  await v.pg.waitForTimeout(300);
  if ((await v.dialog.count()) !== 1 || (await v.pg.locator("dialog").count()) !== 1) throw new Error("not exactly one dialog");
  same(await v.programs(), NOTHING, "after a held key");
  await v.agree.dblclick();
  await v.pg.locator(".playground .console", { hasText: "it ran" }).waitFor({ timeout: 240000 });
  await v.pg.waitForTimeout(500);
  same(await v.programs(), ONCE, "after I agree");
  await v.close();
});

await test("agreement: works with the keyboard alone, and focus goes back", async () => {
  const v = await newVisitor();
  await v.pg.goto(BASE + L("c-hello", 1).slice(1) + "/");
  const blank = v.pg.locator("input.blank").first();
  await blank.fill("printf");
  await blank.press("Enter");
  await v.dialog.waitFor();
  const focused = () => v.pg.evaluate(() => document.activeElement?.textContent || document.activeElement?.className);
  same(await focused(), "Before you run code", "focus when the question opens");
  const stops = [];
  for (let i = 0; i < 3; i++) {
    await v.pg.keyboard.press("Tab");
    stops.push(await focused());
  }
  same(stops.join(" | "), "Terms (opens in a new tab) | I agree | Not now", "the Tab stops");
  await v.pg.keyboard.press("Tab");
  if (await v.pg.evaluate(() => !!document.activeElement?.closest("#main, .topbar, .footer"))) throw new Error("Tab reached the page behind the question");
  await v.pg.keyboard.press("Escape");
  await v.dialog.waitFor({ state: "hidden" });
  if (!(await blank.evaluate((e) => e === document.activeElement))) throw new Error("focus didn't go back to the blank");
  same(await v.programs(), NOTHING, "after Escape");
  await v.pg.keyboard.press("Enter");
  await v.dialog.waitFor();
  await v.pg.keyboard.press("Tab");
  await v.pg.keyboard.press("Tab");
  await v.pg.keyboard.press("Space");
  await v.pg.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 240000 });
  same(await v.programs(), ONCE, "after I agree");
  await v.close();
});

await test("agreement: the dialog passes axe in both themes and fits a 320px screen", async () => {
  for (const colorScheme of ["dark", "light"])
    for (const [width, height, textScale] of [[1360, 900, 1], [320, 568, 1], [320, 568, 1.3]]) {
      const v = await newVisitor({ viewport: { width, height }, colorScheme }, { version: 1, settings: { textScale } });
      const where = `${colorScheme} ${width}px, text x${textScale}`;
      await v.pg.goto(BASE + "playground/");
      await v.pg.getByRole("button", { name: /^Run$/ }).click();
      await v.dialog.waitFor();
      same(await v.pg.evaluate(() => document.documentElement.dataset.theme), colorScheme, "the theme");
      await axe(where, v.pg);
      const fit = await v.dialog.evaluate((d) => {
        const r = d.getBoundingClientRect();
        return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, sideways: d.scrollWidth > d.clientWidth || document.documentElement.scrollWidth > innerWidth };
      });
      if (!fit.inside || fit.sideways) throw new Error(`${where}: ${JSON.stringify(fit)}`);
      for (const b of [v.agree, v.notNow]) {
        await b.scrollIntoViewIfNeeded();
        const { width: w, height: h } = await b.boundingBox();
        if (w < 24 || h < 24) throw new Error(`${where}: a button is ${w}x${h}`);
      }
      if (SHOTS) await v.pg.screenshot({ path: path.join(SHOTS, `agreement-${colorScheme}-${width}-${textScale}.png`) });
      await v.close();
    }
});

await test("agreement: Terms opens in a new tab, other tabs count, and Back cancels", async () => {
  const v = await newVisitor();
  await v.pg.goto(BASE);
  await v.pg.locator("#main-nav").getByRole("link", { name: "Playground" }).click();
  await v.pg.getByLabel("C (C17)").check();
  await v.pg.getByRole("button", { name: /^Run$/ }).click();
  const [terms] = await Promise.all([v.ctx.waitForEvent("page"), v.dialog.getByRole("link", { name: /^Terms/ }).click()]);
  await terms.getByRole("heading", { name: "Terms and privacy", level: 1 }).waitFor();
  same(new URL(terms.url()).pathname, `${BASE_PATH}terms/`, "Terms opened");
  if (!(await v.dialog.isVisible())) throw new Error("reading the terms closed the question");
  // Back leaves the page that asked: the question goes with it, and nothing runs.
  await v.pg.goBack();
  await v.pg.getByText("writing real code").waitFor();
  await v.dialog.waitFor({ state: "hidden" });
  await v.pg.waitForTimeout(300);
  same(await v.programs(), NOTHING, "after Back");
  same(await v.pg.evaluate(() => document.activeElement?.tagName), "H1", "focus after Back");
  // Accepted in one tab while the other is asking: that one keeps its question, and its next run doesn't ask.
  const other = await v.ctx.newPage();
  for (const p of [v.pg, other]) {
    await p.goto(BASE + "playground/");
    await p.getByLabel("C (C17)").check();
    await p.getByRole("button", { name: /^Run$/ }).click();
  }
  await v.agree.click();
  await v.pg.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 240000 });
  await other.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
  await other.getByRole("button", { name: /^Run$/ }).click();
  await other.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 240000 });
  if (await other.getByRole("dialog").count()) throw new Error("asked in a second tab after it was accepted in the first");
  await v.close();
});

await test("agreement: works offline, after the compiler was downloaded ahead of time", async () => {
  const v = await newVisitor({ serviceWorkers: "allow" });
  await v.pg.goto(BASE + "playground/");
  await v.pg.evaluate(() => navigator.serviceWorker.ready);
  await v.pg.getByLabel("C (C17)").check();
  await v.pg.getByRole("button", { name: "Load it now" }).click();
  await v.pg.getByText("Compiler ready").first().waitFor({ timeout: 240000 });
  if (await v.dialog.count()) throw new Error("downloading the compiler asked for the terms");
  same(await v.programs(), NOTHING, "after the download");
  await v.ctx.setOffline(true);
  await v.pg.reload();
  await v.pg.getByRole("button", { name: /^Run$/ }).click();
  await v.agree.click();
  await v.pg.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 120000 });
  await v.pg.reload();
  await v.pg.getByRole("button", { name: /^Run$/ }).click();
  await v.pg.locator(".playground .console", { hasText: "Hello, Ada!" }).waitFor({ timeout: 120000 });
  if (await v.dialog.count()) throw new Error("asked again after a reload offline");
  await v.close();
});

await test("agreement: with storage blocked, it's remembered until the page closes", async () => {
  const v = await newVisitor();
  await v.ctx.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    }),
  );
  await v.pg.goto(BASE + "playground/");
  await setEditorIn(v.pg, HELLO_C, "C (C17)");
  await v.pg.getByRole("button", { name: /^Run$/ }).click();
  await v.agree.click();
  await v.pg.locator(".playground .console", { hasText: "it ran" }).waitFor({ timeout: 240000 });
  // Another page of the site, without reloading.
  await v.pg.locator("#main-nav").getByRole("link", { name: "Projects" }).click();
  await v.pg.locator(`#main a[href*="/projects/${content.projects[0].id}/"]`).first().click();
  await v.pg.getByRole("button", { name: /^Check milestone/ }).click();
  await v.pg.locator(".results").waitFor({ timeout: 60000 });
  await v.pg.goto(BASE + "playground/");
  await v.pg.getByRole("button", { name: /^Run$/ }).click();
  await v.dialog.waitFor();
  await v.close();
});

await test("agreement: the answer is saved on its own, and stays out of transfer links, progress files and GitHub sync", async () => {
  const v = await newVisitor();
  await v.pg.goto(BASE + L("c-hello", 1).slice(1) + "/");
  await v.pg.locator("input.blank").first().fill("printf");
  await v.pg.getByRole("button", { name: /^Check/ }).click();
  await v.agree.click();
  await v.pg.locator(".banner", { hasText: "All tests passed" }).waitFor({ timeout: 240000 });
  const saved = JSON.parse(await v.pg.evaluate((k) => localStorage.getItem(k), AGREEMENT_KEY));
  if (Object.keys(saved).join() !== "version,date" || saved.version !== TERMS_VERSION || !(Math.abs(Date.now() - Date.parse(saved.date)) < 60000)) throw new Error("saved " + JSON.stringify(saved));
  const sent = [];
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  await v.ctx.route("https://api.github.com/**", (route) => {
    if (route.request().postData()) sent.push(["GitHub sync", route.request().postDataJSON().files["cpp-arena-progress.json"].content]);
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: route.request().method() === "GET" ? "[]" : '{"id":"g1"}' });
  });
  await v.pg.goto(BASE + "profile/");
  await v.pg.getByRole("button", { name: "Make a transfer link" }).click();
  const link = await v.pg.getByRole("textbox", { name: "Transfer link" }).inputValue();
  sent.push(["the transfer link", await new Response(new Blob([Buffer.from(link.split("#transfer=")[1], "base64url")]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()]);
  const [file] = await Promise.all([v.pg.waitForEvent("download"), v.pg.getByRole("button", { name: "Export progress file" }).click()]);
  sent.push(["the progress file", fs.readFileSync(await file.path(), "utf8")]);
  await v.pg.getByLabel("GitHub token with the gist permission").fill("not-a-real-token");
  await v.pg.getByRole("button", { name: "Connect" }).click();
  await v.pg.getByText("Saved to your secret gist.").first().waitFor({ timeout: 15000 });
  same([...new Set(sent.map(([what]) => what))].sort().join(", "), "GitHub sync, the progress file, the transfer link", "what was checked");
  for (const [what, text] of sent) {
    if (!text.includes('"c-hello-1"')) throw new Error(`${what} has no progress in it`);
    if (/agree|terms/i.test(text) || text.includes(saved.date)) throw new Error(`${what} carries the answer: ${text.slice(0, 300)}`);
  }
  await v.close();
});

await test("keyboard: skip link, focus moves to the new page, editor can be left", async () => {
  await apGo("/learn");
  await ap.keyboard.press("Tab");
  const first = await ap.evaluate(() => document.activeElement?.textContent?.trim());
  if (first !== "Skip to content") throw new Error("first Tab stop is " + first);
  await ap.keyboard.press("Enter");
  const inMain = await ap.evaluate(() => !!document.activeElement?.closest("#main") || document.activeElement?.id === "main");
  if (!inMain) throw new Error("skip link did not move focus to the content");
  await ap.getByRole("link", { name: "Projects" }).first().click();
  await ap.getByRole("heading", { name: "Projects", level: 1 }).waitFor();
  const focused = await ap.evaluate(() => document.activeElement?.tagName + ":" + document.activeElement?.textContent);
  if (!/^H1:Projects/.test(focused)) throw new Error("after navigation focus is on " + focused);
  const title = await ap.title();
  if (title !== "C and C++ projects for beginners to advanced | C/C++ Arena") throw new Error("page title is " + title);
  await apGo(L("c-hello", 3));
  await ap.locator(".cm-content").click();
  await ap.keyboard.press("Escape");
  await ap.keyboard.press("Tab");
  const left = await ap.evaluate(() => !document.activeElement?.closest(".cm-editor"));
  if (!left) throw new Error("Escape then Tab did not leave the code editor");
});

await test("Arena sites: the header button, the footer row and the phone menu link the other four Arenas", async () => {
  const sisters = [["Java Arena", "https://javaarena.com/"], ["RustArena", "https://rustarena.app/"], ["Python Arena", "https://pythonarena.org/"], ["Embedded Arena", "https://embeddedarena.com/"]];
  /** Exactly the other four Arenas' links, in order, each opening in a new tab and saying so. */
  const checkLinks = async (scope, where) => {
    const links = await scope.locator("a").evaluateAll((as) => as.map((a) => ({ text: a.textContent, href: a.getAttribute("href"), target: a.target, rel: a.rel })));
    if (links.length !== sisters.length) throw new Error(`${where} has ${links.length} links`);
    sisters.forEach(([name, url], i) => {
      const l = links[i];
      if (!l.text.startsWith(name) || l.href !== url) throw new Error(`${where}: link ${i + 1} is ${l.text} -> ${l.href}`);
      if (l.target !== "_blank" || !/\bnoopener\b/.test(l.rel) || !l.text.endsWith(" (opens in a new tab)")) throw new Error(`${where}: ${name} doesn't open in a new tab, or doesn't say so (target ${l.target}, rel ${l.rel})`);
    });
  };
  /** All five Arenas in order, this one marked and not a link, the other four opening in a new tab. */
  const checkList = async (list, where) => {
    const names = await list.locator(".arena-name").allTextContents();
    if (names.join(", ") !== "C/C++ Arena, Java Arena, RustArena, Python Arena, Embedded Arena") throw new Error(`${where} lists ${names.join(", ")}`);
    const here = list.locator("li").first();
    if (!(await here.getByText("You're here").count()) || (await here.locator("a").count())) throw new Error(`${where} doesn't mark C/C++ Arena as this site`);
    await checkLinks(list, where);
  };
  await apGo("/learn");
  const button = ap.getByRole("button", { name: "Other Arena sites" });
  await button.waitFor();
  if ((await button.getAttribute("aria-expanded")) !== "false") throw new Error("the Arena button starts open");
  await button.click();
  const panel = ap.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
  await panel.waitFor();
  if ((await button.getAttribute("aria-expanded")) !== "true") throw new Error("the open panel isn't announced as expanded");
  await checkList(panel, "the header panel");
  await axe("Arena sites panel");
  // A click on the panel's text (its title, this site's entry) is not a click outside: it stays open.
  for (const part of [".arena-pop-title", ".arena-here"]) {
    await panel.locator(part).click();
    if (!(await panel.isVisible()) || (await button.getAttribute("aria-expanded")) !== "true") throw new Error(`a click on ${part} closed the panel`);
  }
  await ap.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  if (!(await button.evaluate((b) => b === document.activeElement))) throw new Error("Escape didn't return focus to the Arena button");
  await button.click();
  await panel.waitFor();
  await ap.locator("#main h1").first().click();
  await panel.waitFor({ state: "hidden" });
  // Picking a sister site closes the panel and leaves focus on the button, not on <body>.
  await button.click();
  const java = panel.getByRole("link", { name: /^Java Arena/ });
  await java.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault(), { once: true }));
  await java.click();
  await panel.waitFor({ state: "hidden" });
  if (!(await button.evaluate((b) => b === document.activeElement))) throw new Error("picking a sister site in the panel lost keyboard focus");
  const scale = await ap.evaluate(() => document.documentElement.style.getPropertyValue("--scale"));
  const setScale = (s) => ap.evaluate((v) => document.documentElement.style.setProperty("--scale", v), s);
  // A short tablet window with the Largest text: opening the panel closes the menu, and the panel scrolls
  // inside the window instead of running off the bottom, keeping the focused link in view.
  await ap.setViewportSize({ width: 740, height: 360 });
  await setScale("1.4");
  try {
    await ap.getByRole("button", { name: "Open menu" }).click();
    await ap.locator("#main-nav.nav-open").waitFor();
    await button.click();
    await panel.waitFor();
    if (await ap.locator("#main-nav.nav-open").count()) throw new Error("opening the Arena panel left the menu open under it");
    // Tab to the panel's last link.
    for (let i = 0; i < sisters.length; i++) await ap.keyboard.press("Tab");
    const fit = await panel.evaluate((p) => {
      const box = p.getBoundingClientRect();
      const link = document.activeElement.getBoundingClientRect();
      return { focused: p.contains(document.activeElement), below: Math.ceil(box.bottom - innerHeight), link: [Math.floor(link.top - box.top), Math.floor(box.bottom - link.bottom)] };
    });
    if (!fit.focused || fit.below > 0 || fit.link.some((d) => d < 0)) throw new Error(`in a 740 x 360 window with the Largest text the panel or its last link runs off: ${JSON.stringify(fit)}`);
    const sideways = await ap.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (sideways > 0) throw new Error(`with the Arena panel open at 740px and the Largest text the page scrolls sideways by ${sideways}px`);
    await ap.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
  } finally {
    await setScale(scale);
    await ap.setViewportSize({ width: 1360, height: 900 });
  }
  // Large text (Profile > Text size): no room for the button at 1360px, so it hides instead of pushing the page sideways.
  await setScale("1.125");
  try {
    if (await button.isVisible()) throw new Error("with Large text at 1360px the Arena button still shows in a header with no room for it");
    const sideways = await ap.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (sideways > 0) throw new Error(`with Large text at 1360px the page scrolls sideways by ${sideways}px`);
  } finally {
    await setScale(scale);
  }
  // The footer lists them on every page, at every width.
  const family = ap.locator("footer .arena-family");
  await family.getByRole("heading", { name: "Arena sites" }).waitFor();
  if ((await family.locator("li").count()) !== 5) throw new Error("the footer's Arena row doesn't have five entries");
  await checkList(family, "the footer");
  // Phones: no room in the header, so the other four are in the menu, like the theme switch.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", colorScheme: "dark" });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "learn");
  await pg.locator("#main h1").first().waitFor();
  if (await pg.getByRole("button", { name: "Other Arena sites" }).isVisible()) throw new Error("the Arena button shows in a phone's header");
  await pg.getByRole("button", { name: "Open menu" }).click();
  const group = pg.locator("#main-nav .nav-arenas");
  await group.getByText("Other Arena sites").waitFor();
  await checkLinks(group, "the phone menu");
  // The Theme row after the group gets its own dividing line, so it doesn't read as part of the group.
  if ((await pg.locator("#main-nav .nav-arenas + .nav-theme").evaluate((t) => getComputedStyle(t).borderTopStyle)) !== "solid") throw new Error("no line between the menu's Arena sites and its Theme row");
  const extra = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (extra > 1) throw new Error(`the open menu scrolls sideways by ${extra}px`);
  await axe("the phone menu with the Arena sites", pg);
  await ctx.close();
});

// ---------------------------------------------------------------- terms, licenses and the page policy
await test("terms and privacy: linked from every page's footer, the same text in the HTML and the app, license files there", async () => {
  for (const route of ["/", L("c-hello", 1), "/playground", "/profile", "/no-such-page"]) {
    await go(route);
    const link = page.locator("footer").getByRole("link", { name: "Terms and privacy" });
    await link.waitFor();
    if ((await link.getAttribute("href")) !== `${BASE_PATH}terms/`) throw new Error(`${route}'s footer links to ${await link.getAttribute("href")}`);
    const contact = await page.locator("footer").getByRole("link", { name: "Contact", exact: true }).getAttribute("href");
    if (contact !== `mailto:${CONTACT_EMAIL}`) throw new Error(`${route}'s footer has the contact link ${contact}`);
  }
  await page.locator("footer").getByRole("link", { name: "Terms and privacy" }).click();
  await page.getByRole("heading", { name: "Terms and privacy", level: 1 }).waitFor();
  const squash = (t) => t.replace(/\s+/g, " ").trim();
  const app = squash(await page.locator("#main .md").innerText());
  const html = await (await page.request.get(BASE + "terms/")).text();
  const plain = await page.evaluate((h) => {
    const main = new DOMParser().parseFromString(h, "text/html").querySelector("#main");
    main.querySelectorAll("h1, h1 + p, h1 + p + p").forEach((e) => e.remove());
    const host = document.createElement("div");
    host.className = "md";
    host.append(...main.childNodes);
    document.body.append(host);
    const text = host.innerText;
    host.remove();
    return text;
  }, html);
  if (squash(plain) !== app || app.length < 3000) throw new Error("the pre-rendered terms differ from the app's");
  if (/\{[A-Z]+\}/.test(app)) throw new Error("the terms have an unfilled name");
  const mails = await page.locator("#main .md a", { hasText: "@" }).evaluateAll((as) => as.map((a) => `${a.textContent} ${a.getAttribute("href")}`));
  if (mails.length !== 4 || app.split("@").length !== 5 || mails.some((m) => m !== `${CONTACT_EMAIL} mailto:${CONTACT_EMAIL}`)) throw new Error("the terms' email addresses: " + mails.join(", "));
  const files = await page.locator('#main .md a[href*="/licenses/"]').evaluateAll((as) => as.map((a) => a.href));
  const published = fs.readdirSync(path.join(DIST, "licenses"));
  if (files.length !== published.length) throw new Error(`the page links ${files.length} license files, the site has ${published.length}`);
  for (const f of files) {
    const res = await page.request.get(f);
    if (res.status() !== 200 || (await res.body()).length < 500) throw new Error(`${f}: HTTP ${res.status()}`);
  }
  const npm = await (await page.request.get(BASE + "licenses/npm-packages.txt")).text();
  for (const name of ["react ", "marked ", "@codemirror/view ", "@fontsource-variable/inter ", "browsercc "]) if (!npm.includes("\n" + name)) throw new Error(name + "is missing from npm-packages.txt");
  // A link to a section opens at that section, with its heading below the sticky top bar.
  await go("/terms/#privacy");
  await page.waitForFunction(
    () => {
      const top = document.getElementById("privacy")?.getBoundingClientRect().top ?? 9999;
      return top >= document.querySelector(".topbar").getBoundingClientRect().bottom && top < 200;
    },
    null,
    { timeout: 5000 },
  );
  await apGo("/terms");
  await axe("terms");
});

await test("email addresses: every built page keeps them from Cloudflare's rewriting, and links to Contact", async () => {
  let contacts = 0;
  for (const f of fs.readdirSync(DIST, { recursive: true }).filter((f) => f.endsWith(".html"))) {
    const html = fs.readFileSync(path.join(DIST, f), "utf8");
    // Each pair of comments holds one whole link or some text, never part of a tag.
    const rest = html.replace(/<!--email_off-->(?:<a [^<>]*>[^<>]*<\/a>|[^<>]*)<!--\/email_off-->/g, "");
    if (/email_off|mailto:/.test(rest) || rest.includes(CONTACT_EMAIL) || /[\w.+-]+@[\w-]+\.[a-z]/i.test(rest.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ""))) throw new Error(f + " has an email address or link that Cloudflare would rewrite");
    if (html.includes(`<footer class="footer">`) && html.includes(`<!--email_off--><a href="mailto:${CONTACT_EMAIL}">Contact</a><!--/email_off-->`)) contacts++;
    else if (!html.includes('http-equiv="refresh"')) throw new Error(f + " has no contact link");
  }
  if (contacts < 400) throw new Error(`only ${contacts} pages have a contact link`);
});

await test("security: every built page has a Content-Security-Policy that covers all its scripts", async () => {
  const pages = fs.readdirSync(DIST, { recursive: true }).filter((f) => f.endsWith(".html"));
  const noAnalytics = /no analytics/.test(fs.readFileSync("src/pages/terms.md", "utf8"));
  if (pages.length < 700) throw new Error("only " + pages.length + " pages");
  for (const f of pages) {
    const html = fs.readFileSync(path.join(DIST, f), "utf8");
    const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    if (!policy) throw new Error(f + " has no policy");
    if (html.indexOf("<script") < html.indexOf("Content-Security-Policy")) throw new Error(f + " has a script before its policy");
    if (policy.includes("cloudflareinsights") && noAnalytics) throw new Error("this build has Cloudflare's analytics, but src/pages/terms.md says \"no analytics\": change the text, or unset CF_BEACON_TOKEN");
    const scripts = policy.match(/script-src ([^;]+)/)[1].replace("https://static.cloudflareinsights.com", "");
    if (/'unsafe-(inline|eval)'|\*|https?:/.test(scripts)) throw new Error(`${f} allows ${scripts}`);
    for (const h of inlineHashes(html)) if (!scripts.includes(h)) throw new Error(`${f} doesn't allow its own inline script`);
    if (/<[a-z][^>]*\son[a-z]+=/i.test(html.replace(/<(script|pre|code)\b[\s\S]*?<\/\1>/g, ""))) throw new Error(f + " has an inline event handler, which the policy blocks");
  }
});

await test("security: the policy stops scripts and requests it doesn't allow", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  await pg.goto(BASE + "learn/");
  const before = cspBlocked.length;
  const r = await pg.evaluate(async () => {
    const blocked = [];
    document.addEventListener("securitypolicyviolation", (e) => blocked.push(e.effectiveDirective));
    const box = document.createElement("div");
    document.body.append(box);
    box.innerHTML = "<img src='data:,' onerror='window.__ran = 1'>";
    const s = document.createElement("script");
    s.textContent = "window.__ran = 2";
    document.body.append(s);
    await fetch("https://example.com/").catch(() => {});
    await new Promise((done) => setTimeout(done, 300));
    return { ran: window.__ran, blocked };
  });
  if (r.ran || !["script-src-attr", "script-src-elem", "connect-src"].every((d) => r.blocked.includes(d))) throw new Error(JSON.stringify(r));
  if (cspBlocked.length === before) throw new Error("the last test of this file wouldn't notice a blocked script");
  cspBlocked.length = before; // these were on purpose
  await ctx.close();
});

// ---------------------------------------------------------------- SEO
/** The structured data in a pre-rendered page. */
const jsonld = async (route) => {
  const html = await (await page.request.get(BASE + (route === "/" ? "" : route.slice(1) + "/"))).text();
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
};
await test("SEO: real URLs, per-page metadata, sitemap and old hash links", async () => {
  const get = async (p) => (await page.request.get(BASE + p)).text();
  const step = await get(L("c-pointers", 2).slice(1) + "/");
  for (const [re, what] of [
    [/<title>Change the caller's variable · Pointers \(C\) \| C\/C\+\+ Arena<\/title>/, "title"],
    [/<meta name="description" content="Remember from the functions module: C passes arguments by value/, "description"],
    [new RegExp(`<link rel="canonical" href="https://[^"]+${L("c-pointers", 2)}/"`), "canonical"],
    [/<meta property="og:image"/, "og:image"],
    [/"@type":"LearningResource"/, "structured data"],
    [/<h1>Change the caller's variable<\/h1>/, "pre-rendered content"],
  ])
    if (!re.test(step)) throw new Error("step page is missing its " + what);
  // Lessons, topics, projects, pro and visualization pages carry a BreadcrumbList ending at the page's own address.
  for (const [route, ...middle] of [[L("c-pointers", 2), "/learn/", "/learn/c-pointers/"], ["/learn/c-pointers", "/learn/"], ["/topics/c-pointers", "/topics/"], ["/projects/calculator", "/projects/"], ["/pro/toolchain", "/pro/"], ["/visualize/list-push", "/visualize/"]]) {
    const crumbs = (await jsonld(route)).find((j) => j["@type"] === "BreadcrumbList")?.itemListElement ?? [];
    const items = crumbs.map((c) => new URL(c.item).pathname);
    if (JSON.stringify(items) !== JSON.stringify(["/", ...middle, route + "/"]) || crumbs.some((c, i) => c.position !== i + 1 || !c.name)) throw new Error(`${route} has a wrong BreadcrumbList: ${JSON.stringify(crumbs)}`);
  }
  const home = await get("");
  if (!/"@type":"Course"/.test(home)) throw new Error("home page has no Course structured data");
  const sitemap = await get("sitemap.xml");
  const urls = (sitemap.match(/<loc>/g) ?? []).length;
  if (urls < 380) throw new Error("sitemap has only " + urls + " URLs");
  for (const p of ["/topics/c-pointers/", "/visualize/list-push/", "/daily/", "/placement/", "/next/", "/playground/", "/terms/"]) if (!sitemap.includes(p)) throw new Error("sitemap is missing " + p);
  const topicHtml = await get("topics/c-pointers/");
  if (!/"@type":"TechArticle"/.test(topicHtml) || !/<h1>Pointers in C explained<\/h1>/.test(topicHtml)) throw new Error("topic page is not pre-rendered");
  const manifest = await page.request.get(BASE + "manifest.webmanifest");
  if (manifest.status() !== 200 || !(await manifest.json()).icons?.length) throw new Error("web app manifest missing");
  if (/profile/.test(sitemap)) throw new Error("the private profile page is in the sitemap");
  const titles = new Set();
  for (const m of content.modules.slice(0, 6)) titles.add((await get(L(m.id, 1).slice(1) + "/")).match(/<title>(.*?)<\/title>/)[1]);
  if (titles.size !== 6) throw new Error("pages share titles");
  // Old links: hash routing (#/learn/c-hello/2) and numbered steps both land on the step's permanent address.
  await page.goto(BASE + "#/learn/c-hello/2");
  await page.waitForURL(new RegExp(`${L("c-hello", 2)}/$`));
  await page.getByRole("heading", { name: "Printing your own text" }).waitFor();
  // Step 6 of cpp-generic was its challenge before new steps were inserted; the old number still opens it.
  const challenge = content.modules.find((m) => m.id === "cpp-generic").steps.find((st) => st.id === "cpp-generic-6");
  const forward = await get("learn/cpp-generic/6/");
  if (!forward.includes(`/learn/cpp-generic/${challenge.slug}/`) || !/http-equiv="refresh"/.test(forward)) throw new Error("old numbered address doesn't forward to the same lesson");
  if (/\/learn\/[a-z0-9-]+\/\d+\//.test(sitemap)) throw new Error("the sitemap lists numbered step addresses");
  await page.goto(BASE + "learn/cpp-generic/6/#hints");
  await page.waitForURL(new RegExp(`/learn/cpp-generic/${challenge.slug}/#hints$`));
  await page.getByRole("heading", { name: challenge.title, level: 1 }).waitFor();
  await page.goto(BASE + "learn/c-hello/2");
  await page.waitForURL(new RegExp(`${L("c-hello", 2)}/$`));
  const res = await page.request.get(BASE + "no-such-page");
  if (res.status() !== 404) throw new Error("unknown pages should return 404, got " + res.status());
  await page.goto(BASE + "no-such-page");
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
});

await test("module pages: every /learn/<module>/ lists its steps, in the HTML and in the app", async () => {
  const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const m of content.modules) {
    const res = await page.request.get(BASE + `learn/${m.id}/`);
    if (res.status() !== 200) throw new Error(`/learn/${m.id}/ returns ${res.status()}`);
    const html = await res.text();
    if (unesc(html.match(/<title>(.*?)<\/title>/)[1]) !== fullTitle(titles.module(m))) throw new Error(`/learn/${m.id}/ has the wrong title`);
    for (const s of m.steps) if (!html.includes(`href="${BASE_PATH}learn/${m.id}/${s.slug}/"`)) throw new Error(`/learn/${m.id}/ doesn't link to its step ${s.slug}`);
    const list = (await jsonld(`/learn/${m.id}`)).find((j) => j["@type"] === "CollectionPage")?.mainEntity?.itemListElement ?? [];
    if (list.length !== m.steps.length) throw new Error(`/learn/${m.id}/ lists ${list.length} steps in its structured data`);
  }
  // The app shows the same page, and its links go to the steps.
  for (const id of ["c-hello", "cpp-move"]) {
    const m = content.modules.find((x) => x.id === id);
    await go(`/learn/${id}/`);
    await page.getByRole("heading", { name: m.title, level: 1 }).waitFor();
    await page.locator("footer .footer-grid").waitFor();
    if ((await page.locator(".steplist li").count()) !== m.steps.length) throw new Error(`the app's /learn/${id}/ doesn't list every step`);
    if ((await page.title()) !== fullTitle(titles.module(m))) throw new Error("the app's module page title is " + (await page.title()));
  }
  await page.locator(".steplist a").first().click();
  await page.getByRole("heading", { name: content.modules.find((x) => x.id === "cpp-move").steps[0].title, level: 1 }).waitFor();
  // A step's breadcrumb leads back to its module.
  await page.locator(".crumbs a", { hasText: content.modules.find((x) => x.id === "cpp-move").title }).click();
  await page.waitForURL(new RegExp(`${BASE_PATH}learn/cpp-move/$`));
  // An unknown module is still "not found".
  await go("/learn/no-such-module/");
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
});

await test("SEO: sitemap lastmod is each page's own content date", async () => {
  const sitemap = await (await page.request.get(BASE + "sitemap.xml")).text();
  const entries = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g)].map((m) => [new URL(m[1]).pathname, m[2]]);
  if (entries.length < 380) throw new Error("only " + entries.length + " sitemap entries");
  const missing = entries.filter(([, d]) => !d);
  if (missing.length) throw new Error(`${missing.length} URLs have no lastmod (is the git history shallow?), e.g. ${missing[0][0]}`);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  for (const [loc, d] of entries) if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > tomorrow) throw new Error(`${loc} has lastmod ${d}`);
  const distinct = new Set(entries.map(([, d]) => d));
  if (distinct.size < 5) throw new Error(`only ${distinct.size} different lastmod dates: ${[...distinct].join(", ")}`);
  for (const [p] of [["/learn/c-hello/"], ["/learn/cpp-move/"]]) if (!entries.some(([loc]) => loc === p)) throw new Error("sitemap is missing " + p);
});

await test("SEO: hub and app pages have structured data, topics have author and dates, no ratings", async () => {
  for (const [route, type] of [
    ["/learn", "CollectionPage"],
    ["/projects", "CollectionPage"],
    ["/pro", "CollectionPage"],
    ["/topics", "CollectionPage"],
    ["/visualize", "CollectionPage"],
    ["/learn/c-hello", "CollectionPage"],
    ["/daily", "WebPage"],
    ["/deathmatch", "WebPage"],
    ["/playground", "WebApplication"],
    ["/placement", "Quiz"],
    ["/next", "Article"],
  ]) {
    const lds = await jsonld(route);
    const main = lds.find((j) => j["@type"] === type);
    if (!main) throw new Error(`${route} has no ${type} (has ${lds.map((j) => j["@type"]).join(", ")})`);
    if (main.url && new URL(main.url).pathname !== route + "/") throw new Error(`${route}'s ${type} has the url ${main.url}`);
    if (type === "CollectionPage" && !(main.mainEntity?.itemListElement?.length > 0 && main.mainEntity.itemListElement.every((it, i) => it.position === i + 1 && it.name && it.url.endsWith("/"))))
      throw new Error(`${route}'s ItemList is empty or malformed`);
    if (!lds.some((j) => j["@type"] === "BreadcrumbList")) throw new Error(`${route} has no BreadcrumbList`);
  }
  for (const slug of ["c-hello-world", "c-pointers"]) {
    const art = (await jsonld(`/topics/${slug}`)).find((j) => j["@type"] === "TechArticle");
    for (const k of ["author", "publisher", "datePublished", "dateModified", "image"]) if (!art?.[k]) throw new Error(`/topics/${slug}/ TechArticle has no ${k}`);
    if (!(Date.parse(art.datePublished) <= Date.parse(art.dateModified))) throw new Error(`/topics/${slug}/ was modified (${art.dateModified}) before it was published (${art.datePublished})`);
    const img = await page.request.get(BASE + new URL(art.image).pathname.replace(/^\//, ""));
    if (img.status() !== 200) throw new Error(`/topics/${slug}/'s image ${art.image} doesn't exist`);
  }
  const rated = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith(".html") && /"@type":"(Aggregate)?Rating"|"(aggregateRating|review)":/.test(fs.readFileSync(f, "utf8"))) rated.push(path.relative(DIST, f));
    }
  };
  walk(DIST);
  if (rated.length) throw new Error("ratings in structured data: " + rated.slice(0, 5).join(", "));
});

await test("SEO: titles fit in search results and the app keeps the pre-rendered title", async () => {
  const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const sitemap = await (await page.request.get(BASE + "sitemap.xml")).text();
  const long = [];
  for (const [, loc] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const rel = new URL(loc).pathname.replace(/^\//, "");
    const title = unesc(fs.readFileSync(path.join(DIST, rel, "index.html"), "utf8").match(/<title>(.*?)<\/title>/)[1]);
    if (title.length > 60) long.push(`${title.length} ${title}`);
  }
  if (long.length) throw new Error(`${long.length} titles over 60 characters:\n  ${long.slice(0, 10).join("\n  ")}`);
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  const routes = ["/", "/learn", "/learn/c-hello", L("c-pointers", 2), "/deathmatch", "/daily", "/placement", "/playground", "/next", "/terms", "/projects", "/projects/calculator", "/pro", "/pro/toolchain", "/topics", "/topics/c-hello-world", "/visualize", "/visualize/variables"];
  for (const route of routes) {
    const url = BASE + (route === "/" ? "" : route.slice(1) + "/");
    const raw = unesc((await (await pg.request.get(url)).text()).match(/<title>(.*?)<\/title>/)[1]);
    await pg.goto(url);
    await pg.locator("footer .footer-grid").waitFor();
    await pg.waitForTimeout(100);
    const shown = await pg.title();
    if (shown !== raw) throw new Error(`${route}: the HTML's title is "${raw}" but the app sets "${shown}"`);
  }
  await ctx.close();
});

await test("SEO: app pages have their real content in the pre-rendered HTML", async () => {
  const words = async (route) => {
    const html = await (await page.request.get(BASE + (route === "/" ? "" : route.slice(1) + "/"))).text();
    const main = html.match(/<main id="main" class="main prerendered md">([\s\S]*?)<\/main>/)?.[1] ?? "";
    return main.replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
  };
  for (const [route, min] of [["/", 300], ["/daily", 150], ["/placement", 120], ["/deathmatch", 150], ["/projects/calculator", 150], ["/learn/c-hello", 100]]) {
    const n = await words(route);
    if (n < min) throw new Error(`${route}'s pre-rendered HTML has only ${n} words (want ${min}+)`);
  }
});

// ---------------------------------------------------------------- trailing slashes
// Pages live at /learn/, /learn/<module>/<step>/ (their canonical address and the sitemap's);
// a link to /learn costs a redirect on GitHub Pages, so every internal link has the slash.
/** Links in this HTML to site pages (not files, not outside links) that lack the trailing slash. */
function unslashed(hrefs) {
  return hrefs.filter((h) => h.startsWith(BASE_PATH) && withSlash(h) !== h);
}

await test("trailing slashes: withSlash keeps files, outside links, queries and hashes", async () => {
  for (const [input, want] of [
    ["/learn", "/learn/"],
    ["/learn/", "/learn/"],
    ["/", "/"],
    ["/learn/x?y=1#z", "/learn/x/?y=1#z"],
    ["/learn/x#z", "/learn/x/#z"],
    ["/profile#transfer=abc", "/profile/#transfer=abc"],
    ["/learn/x/?y=1", "/learn/x/?y=1"],
    ["/sitemap.xml", "/sitemap.xml"],
    ["/assets/index-abc.js", "/assets/index-abc.js"],
    ["/icon-192.png", "/icon-192.png"],
    ["/pro/cpp-arena-pro.tar.gz", "/pro/cpp-arena-pro.tar.gz"],
    ["/toolchain/clang.wasm.gz", "/toolchain/clang.wasm.gz"],
    ["/CNAME", "/CNAME"],
    ["https://cpparena.com/learn", "https://cpparena.com/learn"],
    ["mailto:someone@example.com", "mailto:someone@example.com"],
    ["//cdn.example.com/x", "//cdn.example.com/x"],
    ["#main", "#main"],
    ["?q=1", "?q=1"],
  ]) {
    if (withSlash(input) !== want) throw new Error(`withSlash(${input}) is ${withSlash(input)}, expected ${want}`);
  }
});

await test("trailing slashes: every pre-rendered page links to site pages with the slash", async () => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith(".html")) files.push(f);
    }
  };
  walk(DIST);
  if (files.length < 300) throw new Error(`only ${files.length} pre-rendered pages in dist/`);
  const bad = [];
  let pageLinks = 0;
  for (const f of files) {
    const html = fs.readFileSync(f, "utf8");
    const hrefs = [...html.matchAll(/<a\s[^>]*href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    pageLinks += hrefs.filter((h) => h.startsWith(BASE_PATH)).length;
    for (const h of unslashed(hrefs)) bad.push(`${path.relative(DIST, f)}: ${h}`);
    // Old step addresses forward to the slashed address too.
    const refresh = /http-equiv="refresh" content="0; url=([^"]+)"/.exec(html)?.[1];
    if (refresh && unslashed([refresh]).length) bad.push(`${path.relative(DIST, f)}: refresh to ${refresh}`);
    // Canonical links already end in a slash; links must point at exactly those addresses.
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
    if (canonical && !canonical.endsWith("/")) bad.push(`${path.relative(DIST, f)}: canonical ${canonical}`);
  }
  if (bad.length) throw new Error(`${bad.length} links without the trailing slash, e.g.\n  ${bad.slice(0, 10).join("\n  ")}`);
  if (pageLinks < files.length * 5) throw new Error(`only ${pageLinks} internal links found in ${files.length} pages`);
  // The links the nav, breadcrumbs and lesson lists have, exactly.
  const learn = fs.readFileSync(path.join(DIST, "learn", "index.html"), "utf8");
  for (const want of ["learn/", "deathmatch/", "daily/", L("c-hello", 1).slice(1) + "/"]) if (!learn.includes(`href="${BASE_PATH}${want}"`)) throw new Error(`/learn/ has no link to ${BASE_PATH}${want}`);
  const step = fs.readFileSync(path.join(DIST, L("c-hello", 2).slice(1), "index.html"), "utf8");
  if (!step.includes(`<nav aria-label="Breadcrumb"><a href="${BASE_PATH}learn/">`)) throw new Error("the step page's breadcrumb doesn't link to /learn/");
  if (!step.includes(`href="${BASE_PATH}${L("c-hello", 1).slice(1)}/"`)) throw new Error("the step page's previous link has no trailing slash");
});

await test("trailing slashes: the running app links with the slash and fixes addresses without it", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const pg = await ctx.newPage();
  const appLinks = async () =>
    unslashed(await pg.locator("a[href]").evaluateAll((as, base) => as.map((a) => a.getAttribute("href")).filter((h) => h.startsWith(base)), BASE_PATH));
  for (const route of ["", "learn/", L("c-hello", 2).slice(1) + "/", "topics/", "topics/c-pointers/", "projects/", "pro/", "pro/toolchain/", "visualize/", "profile/", "next/", "deathmatch/", "daily/"]) {
    await pg.goto(BASE + route);
    await pg.locator("footer .footer-grid").waitFor();
    await pg.locator("#main h1").first().waitFor();
    await pg.waitForTimeout(200);
    const bad = await appLinks();
    if (bad.length) throw new Error(`/${route} links without the trailing slash: ${[...new Set(bad)].slice(0, 10).join(", ")}`);
  }
  // NavLink still marks the current section.
  await pg.goto(BASE + "learn/");
  await pg.locator("footer .footer-grid").waitFor();
  const active = await pg.locator('#main-nav a[aria-current="page"]').first().getAttribute("href");
  if (active !== `${BASE_PATH}learn/`) throw new Error("the Learn nav link isn't marked current, got " + active);
  // Following a link in the app lands on the slashed address.
  await pg.goto(BASE + L("c-hello", 2).slice(1) + "/");
  await pg.locator(".crumbs a", { hasText: /^Learn$/ }).first().click();
  await pg.waitForURL(new RegExp(`${BASE_PATH}learn/$`));
  // An address without the slash is fixed in place, keeping the query and hash.
  await pg.goto(BASE + "learn?x=1#top");
  await pg.waitForURL((u) => u.pathname === `${BASE_PATH}learn/` && u.search === "?x=1" && u.hash === "#top");
  await pg.goto(BASE + L("c-hello", 2).slice(1));
  await pg.waitForURL(new RegExp(`${L("c-hello", 2)}/$`));
  await pg.getByRole("heading", { name: content.modules.find((m) => m.id === "c-hello").steps[1].title, level: 1 }).waitFor();
  await ctx.close();
});

await test("security: no page broke its Content-Security-Policy during any of these tests", () => {
  if (cspBlocked.length) throw new Error([...new Set(cspBlocked)].slice(0, 5).join("\n"));
});

await a11yCtx.close();

const realErrors = errors.filter((e) => !/favicon|Failed to load resource: the server responded with a status of 404/.test(e));
if (realErrors.length) {
  console.log("\nBrowser errors:\n  " + realErrors.join("\n  "));
}
await browser.close();
server.close();
console.log(failures ? `\n${failures} e2e failure(s)` : "\nall e2e checks passed");
process.exit(failures ? 1 : 0);
