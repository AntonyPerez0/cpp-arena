import { CONTACT_EMAIL, SITE_NAME } from "./page-titles.js";
import { withSlash } from "./trailing-slash.js";

// Where the project lives. Reports and the footer link here.
export const REPO = "AntonyPerez0/cpp-arena";
export const REPO_URL = `https://github.com/${REPO}`;
export const SITE_URL = "https://cpparena.com";

export type ReportInfo = {
  /** What the learner was on, for example "Lesson step" or "Deathmatch drill". */
  kind: string;
  /** Short name for the issue title. */
  title: string;
  /** Stable id (step id, drill id, project and milestone). */
  id: string;
  /** Page address, if there is one. */
  path?: string;
  code?: string;
  /** Latest result, for example "2 of 3 tests failed". */
  result?: string;
};

/** A link that opens a pre-filled GitHub issue. Long code is cut so the address stays within browser limits. */
export function reportUrl(r: ReportInfo): string {
  const code = r.code ? (r.code.length > 3500 ? r.code.slice(0, 3500) + "\n/* ...cut... */" : r.code) : "";
  const body = [
    `**${r.kind}:** ${r.title}`,
    `**ID:** \`${r.id}\``,
    r.path ? `**Page:** ${SITE_URL}${withSlash(r.path)}` : "",
    "",
    "**What went wrong?**",
    "<!-- For example: the hint is confusing, my correct answer was marked wrong, a typo, the explanation is unclear. -->",
    "",
    "",
    r.result ? `**Last result:** ${r.result}` : "",
    code ? "**My code:**\n```" + "\n" + code + "\n```" : "",
    "",
    `<sub>Browser: ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}</sub>`,
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
  const q = new URLSearchParams({ title: `[${r.kind}] ${r.title}`, body, labels: "content" });
  return `${REPO_URL}/issues/new?${q.toString()}`;
}

/** Mail apps and browsers can cut or refuse a mailto: address much longer than this. */
const MAX_MAILTO = 1900;

/** A link that starts an email about a shared program. `link` is its share link, left out when the address would get too long. */
export function reportProgramUrl(link: string): string {
  const mailto = (where: string) => {
    const body = ["What does this program do that it shouldn't?", "", "Where did you find the link?", "", "The link:", where].join("\r\n");
    return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Report a shared program on ${SITE_NAME}`)}&body=${encodeURIComponent(body)}`;
  };
  const full = mailto(link);
  return full.length < MAX_MAILTO ? full : mailto("(please paste it here)");
}
