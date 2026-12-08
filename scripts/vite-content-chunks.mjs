// Splits src/generated/content.json into pieces the app loads when a page needs them, so no
// page downloads (and parses) the whole course. See src/content/index.ts for the loading side.
//
//   virtual:content            what every page needs: the course outline (modules with each
//                              step's id, title, address and kind), the placement quiz, the
//                              "next" page and a few counts
//   virtual:content/steps      one loader per module, for...
//   virtual:content/steps/<id> ...the rest of that module's steps (text, exercise, tests)
//   virtual:content/<part>     drills, projects, pro, topics: each in full
//
// content.json itself is unchanged (scripts/prerender.mjs and the content checks read it whole).
import fs from "node:fs";
import path from "node:path";

const PREFIX = "virtual:content";
const PARTS = ["drills", "projects", "pro", "topics"];
/** The step fields the outline keeps (the curriculum page shows each step's kind); the rest loads with the step's module. */
const OUTLINE_STEP = ["id", "title", "slug", "kind", "mode", "moreCount"];

export function contentChunks(root) {
  const file = path.join(root, "src/generated/content.json");
  let cache = null;
  const read = () => {
    const mtime = fs.statSync(file).mtimeMs;
    if (!cache || cache.mtime !== mtime) cache = { mtime, content: JSON.parse(fs.readFileSync(file, "utf8")) };
    return cache.content;
  };
  // JSON.parse of a string literal is faster for the browser to load than the same object literal.
  const json = (v) => `export default JSON.parse(${JSON.stringify(JSON.stringify(v))});`;

  function load(id) {
    const c = read();
    if (id === PREFIX) {
      const drillsByTopic = {};
      const drillsByStep = {};
      for (const d of c.drills) {
        drillsByTopic[d.topic] = (drillsByTopic[d.topic] ?? 0) + 1;
        if (d.step) (drillsByStep[d.step] ??= []).push([d.id, d.topic]);
      }
      return json({
        modules: c.modules.map((m) => ({ ...m, steps: m.steps.map((s) => Object.fromEntries(OUTLINE_STEP.filter((k) => k in s).map((k) => [k, s[k]]))) })),
        placement: c.placement ?? [],
        next: c.next,
        counts: {
          drills: c.drills.length,
          interviewDrills: c.drills.filter((d) => d.id.startsWith("interview")).length,
          drillsByTopic,
          drillsByStep,
          projects: c.projects.length,
          projectMilestones: Object.fromEntries(c.projects.map((p) => [p.id, p.milestones.length])),
          pro: (c.pro ?? []).length,
          topics: (c.topics ?? []).length,
        },
      });
    }
    if (id === PREFIX + "/steps") {
      const entries = c.modules.map((m) => `  ${JSON.stringify(m.id)}: () => import(${JSON.stringify(`${PREFIX}/steps/${m.id}`)}),`);
      return `export default {\n${entries.join("\n")}\n};`;
    }
    if (id.startsWith(PREFIX + "/steps/")) {
      const m = c.modules.find((x) => x.id === id.slice((PREFIX + "/steps/").length));
      if (!m) return null;
      return json(m.steps.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !OUTLINE_STEP.includes(k)))));
    }
    const part = id.slice(PREFIX.length + 1);
    if (PARTS.includes(part)) return json(c[part] ?? []);
    return null;
  }

  return {
    name: "content-chunks",
    resolveId(id) {
      if (id === PREFIX || id.startsWith(PREFIX + "/")) return "\0" + id;
    },
    load(id) {
      if (!id.startsWith("\0" + PREFIX)) return;
      this.addWatchFile(file);
      const code = load(id.slice(1));
      if (code == null) this.error(`Unknown content module ${id.slice(1)}`);
      return code;
    },
  };
}
