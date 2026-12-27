import { useCallback, useRef, useState } from "react";
import { hasAgreed, requireAgreement, RunCancelled } from "./agreement";

/**
 * For anything that runs the learner's program: `run(job)` does the job unless one is already going,
 * and `busy` is true meanwhile. The first time, it asks for the terms before `busy` changes or the
 * job starts; if they aren't accepted, the job never starts and nothing changes on the page.
 */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = useCallback(async (job: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      if (!hasAgreed()) await requireAgreement();
      setBusy(true);
      await job();
    } catch (e) {
      if (!(e instanceof RunCancelled)) throw e;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
