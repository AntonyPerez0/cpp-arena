// Publishes the licenses of the software the site is built from, as those licenses ask of copies.
// Runs at the end of the build and writes, next to the texts copied from public/licenses/:
//   dist/licenses/npm-packages.txt          the name, version and license text of every npm package
//                                           in the site (the production dependencies, fonts included)
//   dist/licenses/third-party-notices.txt   THIRD_PARTY_NOTICES.md
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "dist", "licenses");

const tree = JSON.parse(execFileSync("npm", ["ls", "--omit=dev", "--all", "--json", "--long"], { cwd: ROOT, encoding: "utf8", maxBuffer: 32 << 20 }));
const seen = new Map();
const walk = (deps) => {
  for (const d of Object.values(deps ?? {})) {
    if (d.path && !seen.has(d.path)) seen.set(d.path, d);
    walk(d.dependencies);
  }
};
walk(tree.dependencies);

const missing = [];
const line = "=".repeat(78);
const parts = [...seen.keys()]
  .map((dir) => ({ dir, pkg: JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) }))
  .sort((a, b) => a.pkg.name.localeCompare(b.pkg.name))
  .map(({ dir, pkg }) => {
    // Every license file: a package can have several (LICENSE-MIT and LICENSE-APACHE).
    const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying)([-.].*)?$/i.test(f)).sort();
    if (!files.length) missing.push(pkg.name);
    const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
    const repo = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    const text = files.length
      ? files.map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim()).join("\n\n" + "-".repeat(78) + "\n\n")
      : `License: ${pkg.license}${author ? `, by ${author}` : ""} (the package has no separate license file; see ${pkg.homepage ?? repo ?? "its repository"}).`;
    return `${line}\n${pkg.name} ${pkg.version} (${typeof pkg.license === "string" ? pkg.license : JSON.stringify(pkg.license)})\n${pkg.homepage ?? repo ?? ""}\n${line}\n\n${text}\n`;
  });
if (!parts.length) throw new Error("npm ls found no packages");

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, "npm-packages.txt"),
  `Third-party npm packages in C/C++ Arena's published pages (including the Inter and JetBrains Mono fonts).\nThe compiler's parts and their licenses are listed in third-party-notices.txt.\n\n${parts.join("\n")}`,
);
fs.copyFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), path.join(OUT, "third-party-notices.txt"));
console.log(`licenses: ${parts.length} npm packages in licenses/npm-packages.txt; without a license file of their own: ${missing.join(", ") || "none"}`);
