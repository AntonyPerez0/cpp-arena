// When each page's content was first published and last changed, from the git history of the
// files it's built from, for sitemap.xml's <lastmod> and the articles' datePublished/dateModified.
//
// A file's date is its last commit. A list item inside a shared file (one lesson step, one topic)
// gets the newest commit among its own lines (git blame), so editing one step doesn't date every
// page built from that file. Lines not committed yet count as changed now.
//
// Needs the full history: in a shallow clone every file would date from the one commit there,
// so then (or without git) there are no dates at all and the sitemap leaves <lastmod> out.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export function contentDates(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  let usable = false;
  try {
    usable = git("rev-parse", "--is-shallow-repository").trim() === "false";
  } catch {
    /* not a git checkout */
  }
  if (!usable) console.warn("content-dates: no full git history (shallow clone or no git), so pages get no dates");

  const rel = (f) => path.relative(root, path.resolve(root, f)).split(path.sep).join("/");
  const now = Date.now();

  /** Milliseconds of each line's last change, from git blame (null for files git doesn't know). */
  const blameCache = new Map();
  function blame(file) {
    if (blameCache.has(file)) return blameCache.get(file);
    let times = null;
    try {
      times = [];
      let sha = "";
      const shaTime = new Map();
      for (const line of git("blame", "--line-porcelain", "--", file).split("\n")) {
        const head = /^([0-9a-f]{40}) \d+ \d+/.exec(line);
        if (head) sha = head[1];
        else if (line.startsWith("committer-time ")) shaTime.set(sha, /^0+$/.test(sha) ? now : Number(line.slice(15)) * 1000);
        else if (line.startsWith("\t")) times.push(shaTime.get(sha));
      }
    } catch {
      times = null;
    }
    blameCache.set(file, times);
    return times;
  }

  /** Last change to any of these files or folders, in milliseconds (0 if none is known). */
  function changed(...files) {
    if (!usable) return 0;
    const out = git("log", "-1", "--format=%ct", "--", ...files.map(rel)).trim();
    let t = out ? Number(out) * 1000 : 0;
    // Uncommitted edits are changes too.
    if (git("status", "--porcelain", "--", ...files.map(rel)).trim()) t = now;
    return t;
  }

  /**
   * The first commit that added these files, or with `pattern`, the first that added or removed a
   * line matching it (git log -G, a basic regular expression), in milliseconds (0 if unknown).
   */
  function added(files, pattern) {
    if (!usable) return 0;
    const how = pattern ? ["-G" + pattern] : ["--diff-filter=A"];
    const first = git("log", "--reverse", "--format=%ct", ...how, "--", ...[].concat(files).map(rel)).split("\n")[0].trim();
    return first ? Number(first) * 1000 : 0;
  }

  /**
   * The items of a top-level YAML list (`key`, or the root list) in a file, each with the
   * newest change among its lines: [{ data, modified }].
   */
  function listItems(file, key) {
    const src = fs.readFileSync(path.resolve(root, file), "utf8");
    const doc = YAML.parseDocument(src);
    const seq = key ? doc.get(key, true) : doc.contents;
    const times = usable ? blame(rel(file)) : null;
    const lineOf = (offset) => src.slice(0, offset).split("\n").length - 1;
    return (seq?.items ?? []).map((node) => {
      let modified = 0;
      if (times && node.range) for (let l = lineOf(node.range[0]); l <= lineOf(Math.max(node.range[0], node.range[2] - 1)); l++) modified = Math.max(modified, times[l] ?? 0);
      return { data: node.toJSON(), modified };
    });
  }

  return { usable, changed, added, listItems };
}

/** YYYY-MM-DD, or null for an unknown date. */
export const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);
/** A full ISO 8601 time in UTC, or null for an unknown date. */
export const isoTime = (ms) => (ms ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z") : null);
