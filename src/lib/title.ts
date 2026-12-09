import { useEffect } from "react";
import { fullTitle } from "./page-titles.js";

export { titles } from "./page-titles.js";

/**
 * Sets the browser tab title (read first by screen readers on navigation): the page's name from
 * `titles` (src/lib/page-titles.js), the same one scripts/prerender.mjs writes into the page's HTML.
 * Null is the home page.
 */
export function useTitle(title: string | null) {
  useEffect(() => {
    document.title = fullTitle(title);
  }, [title]);
}
