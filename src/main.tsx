import React from "react";
import ReactDOM from "react-dom/client";
import App, { preloadPage } from "./App";
import "./styles.css";
import { startAutoSync } from "./lib/sync";
import { withSlash } from "./lib/trailing-slash.js";

// Old links used hash routing (#/learn/c-hello/1). Turn them into real paths.
if (location.hash.startsWith("#/")) {
  history.replaceState(null, "", withSlash(import.meta.env.BASE_URL + location.hash.slice(2)));
}

// Pages' addresses end in a slash (/learn/), like their canonical links; fix one opened without it.
const fixed = withSlash(location.pathname);
if (fixed !== location.pathname) history.replaceState(history.state, "", fixed + location.search + location.hash);

startAutoSync();

// Offline support and "Add to Home screen" (production builds only).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js", { scope: import.meta.env.BASE_URL }).catch(() => {});
  });
}

// The pre-rendered page stays on screen while this page's code and content load, so the app
// replaces it in one step instead of flashing a loading state (or a blank page).
preloadPage(location.pathname)
  .catch(() => {})
  .then(() =>
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    ),
  );
