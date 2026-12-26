// A second layer around the programs people run. A program can only call the WASI functions in
// core.js, none of which reaches the network or the browser's storage. In case a mistake there (or
// in the browser's WebAssembly engine) ever let one do more, the worker it runs in first loses the
// functions that could. (The page's Content-Security-Policy isn't enough: it doesn't cover workers.)
const REMOVED = [
  // network
  "fetch", "fetchLater", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebSocketError", "WebTransport", "EventSource",
  "RTCPeerConnection", "RTCDataChannel", "importScripts", "FontFace", "fonts",
  // storage
  "indexedDB", "caches", "cookieStore", "localStorage", "sessionStorage", "webkitRequestFileSystem", "webkitRequestFileSystemSync",
  "webkitResolveLocalFileSystemURL", "webkitResolveLocalFileSystemSyncURL", "FileSystemSyncAccessHandle",
  // other workers and pages, and everything on navigator (storage, service workers, locks, devices...)
  "Worker", "SharedWorker", "BroadcastChannel", "Notification", "navigator",
];

/**
 * Takes these APIs away from a worker's global object (and the prototypes it inherits from), for good.
 * @param {object} scope the worker's `self`
 * @returns {string[]} the names still there, which should be none
 */
export function lockDown(scope) {
  for (const name of REMOVED) {
    for (let o = scope; o && o !== Object.prototype; o = Object.getPrototypeOf(o))
      if (Object.prototype.hasOwnProperty.call(o, name)) Reflect.deleteProperty(o, name);
    // Also covers a property that can't be deleted but can be shadowed or overwritten.
    Reflect.defineProperty(scope, name, { value: undefined, writable: false, configurable: false });
  }
  return REMOVED.filter((name) => scope[name] !== undefined);
}
