---
name: perf-analysis
description: "Find what limits the speed or memory of a real workload, change that one thing, and prove the win end to end. Use when something is slow, when you propose an optimization, or before you report a speedup or a regression."
---

# Performance analysis

Work on the limit you measured, not on the code that looks slow.

## Find the limiter first

Watch the real workload while it runs. Read the live counters: CPU per process, run queue, I/O wait, memory, lock waits, and cache hits. Take a profile in a separate run, because a profiler slows the work.

Name the one resource or code path that stops the number from being twice as good, and point at the counter or the profile that shows it. If you cannot name it, keep measuring. If a change did not move the number, the limiter was somewhere else.

Do the arithmetic before you write code. Removing a part that takes 10% of the run makes the run at most about 11% faster. Drop the idea if that ceiling is not worth the change.

Prefer to do less work: fewer calls, fewer bytes, or an answer you already have. Try that before you make the same work faster.

## Compare in interleaved runs

- Write down the claim and the smallest gap that would matter before you run.
- Run the sides as A B B A, for at least five rounds, so that warm-up and drift hit both.
- Build and configure both sides as production does. A debug build or a missing index makes the result a comparison of settings.
- Count errors and units of work on both sides. A fast failure looks like a win.
- Report the median and the range. A gap smaller than the spread between runs is no difference.

## A win must show end to end

Measure the path that a person or a job waits on, with realistic data. A faster helper that leaves that number alone is not a win, so revert it. Check what paid for the speed: memory, start-up time, build time, or a harder read.

A result better than the arithmetic allows measured something else, such as a cache, skipped work, or a bug. Find out which before you report it.

Report the verdict, the number with its unit, the number of runs, the range, and the limiter. Report the attempts that did not help too, so nobody repeats them.
