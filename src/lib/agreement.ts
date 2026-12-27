// Before a visitor's first run of code, the site asks them to accept the terms (/terms/).
//
// compileAndRun (src/compiler/client.ts), which every program goes through, waits for
// requireAgreement(), so no button can start a program without it. The interface asks before it
// shows "Running" (src/lib/useRun.ts), and src/components/AgreementDialog.tsx is the question.

/**
 * Which terms people accept. Raising it asks everyone again before their next run, so raise it only
 * for changes to the terms that matter to people, not for corrections or clearer wording.
 */
export const TERMS_VERSION = 1;

/**
 * Where the answer is saved: in this browser, on its own. It must stay out of the progress
 * (src/state/store.ts), which transfer links, progress files and GitHub sync carry to other browsers.
 */
export const AGREEMENT_KEY = "cpp-arena-agreement";

/** The visitor didn't accept the terms, so nothing ran. Not a failure: nothing to show or count. */
export class RunCancelled extends Error {
  constructor() {
    super("The terms weren't accepted, so the program didn't run.");
    this.name = "RunCancelled";
  }
}

/** Whether a saved answer accepts this version of the terms (or a later one). Damaged ones don't. */
export function accepts(saved: string | null, version: number = TERMS_VERSION): boolean {
  try {
    const a = JSON.parse(saved ?? "null");
    return Number.isInteger(a?.version) && a.version >= version && typeof a.date === "string" && !Number.isNaN(Date.parse(a.date));
  } catch {
    return false;
  }
}

/** Set when the browser can't save the answer: it then counts until the page closes. */
let acceptedHere = false;

/** Reads the saved answer each time, so accepting in one tab counts in the others. */
export function hasAgreed(): boolean {
  if (acceptedHere) return true;
  try {
    return accepts(localStorage.getItem(AGREEMENT_KEY));
  } catch {
    return false;
  }
}

function saveAgreement() {
  try {
    localStorage.setItem(AGREEMENT_KEY, JSON.stringify({ version: TERMS_VERSION, date: new Date().toISOString() }));
  } catch {
    /* storage blocked or full */
  }
  if (!hasAgreed()) acceptedHere = true;
}

let showDialog: (() => void) | null = null;
let waiting: { answer: (agreed: boolean) => void; since: number } | null = null;
let asked = 0;

/** The dialog that asks (one per page). It calls answerAgreement() once the visitor has chosen. */
export function setAgreementDialog(show: (() => void) | null) {
  showDialog = show;
}

/**
 * Resolves once the terms are accepted, asking if they aren't yet; rejects with RunCancelled if the
 * visitor says no. While the question is on screen, anything else that wants to run is cancelled, so
 * there is one dialog and "I agree" starts one program.
 */
export function requireAgreement(): Promise<void> {
  if (hasAgreed()) return Promise.resolve();
  if (!showDialog || waiting) return Promise.reject(new RunCancelled());
  const show = showDialog;
  return new Promise((resolve, reject) => {
    waiting = { answer: (agreed) => (agreed ? resolve() : reject(new RunCancelled())), since: performance.now() };
    show();
  });
}

/** The visitor's choice. Does nothing if no one is waiting for it. */
export function answerAgreement(agreed: boolean) {
  if (!waiting) return;
  const { answer, since } = waiting;
  waiting = null;
  asked += performance.now() - since;
  if (agreed) saveAgreement();
  answer(agreed);
}

/** A clock in milliseconds that stands still while the question is on screen, for timing answers. */
export function runClock(): number {
  const now = performance.now();
  return now - asked - (waiting ? now - waiting.since : 0);
}
