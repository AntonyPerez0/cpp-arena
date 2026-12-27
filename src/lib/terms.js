// The page /terms/ (src/pages/terms.md), filled in the same way for the app (src/pages/Terms.tsx)
// and the pre-renderer (scripts/prerender.mjs). Change the date whenever the text changes.
import { CONTACT_EMAIL, SITE_NAME } from "./page-titles.js";

export const TERMS_UPDATED = "26 December 2026";
export const TERMS_LEAD = `The rules for using ${SITE_NAME}, and what happens to your data.`;

/** The text of terms.md, with links to this site's files under the base path it's served from. */
export const termsText = (text, base) =>
  text.replaceAll("{SITE}", SITE_NAME).replaceAll("{EMAIL}", `[${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})`).replace(/\]\(\//g, "](" + base);
