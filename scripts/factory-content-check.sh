#!/bin/sh
# Runs the content check CI runs, then puts src/generated/content.json back only if the
# sole change is its generatedAt timestamp. Any other change stays, so the gate's tree check sees it.
npm run content -- --no-cache || exit $?
node -e '
const { execFileSync } = require("child_process");
const fs = require("fs");
const file = "src/generated/content.json";
const strip = (s) => s.replace(/"generatedAt":"[^"]*"/, "\"generatedAt\":\"\"");
const head = execFileSync("git", ["show", "HEAD:" + file], { encoding: "utf8", maxBuffer: 1 << 28 });
const now = fs.readFileSync(file, "utf8");
if (strip(head) === strip(now)) execFileSync("git", ["checkout", "--", file]);
'
