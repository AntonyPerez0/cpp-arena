---
name: prioritization
description: "Decide what to work on next, what waits, and what to drop. Use when you triage a backlog, file or rank tasks, or pick between two pieces of work."
---

# Prioritization

Rank work by what it does for the project goal in `brain/goals.md`. If the project has no goal, get one first with the `project-goals` skill, because any order is arbitrary without it.

## The order

1. **Wrong results.** Lost data, wrong output, a security hole, or a red `main`.
2. **A broken loop.** A flaky check, a gate that cannot fail, or a queue that stalls. Every later task pays for it.
3. **The largest gap to the goal.** Take the task that moves the goal's own number, not the one that is quick or interesting.
4. **Everything else.** Most of it should be dropped.

Quality comes before throughput. When reverts or bounces rise, stop adding builders and fix the cause. Landing more changes does not help while the last ones are wrong.

Inside one level, take the task that unblocks others first. Then take the one that would teach you the most if it failed.

## Shape a task before you rank it

A task is ready when a builder who has only the task text can finish it. State the problem, how a person would see that it is fixed, and what is out of scope. Split a task that has two outcomes. If the evidence for a task is a guess, the task is to measure it.

## Drop work

Close a task, with the reason, when:

- nobody can say who would notice if it were never done
- it builds tooling for a problem that has not happened twice
- it duplicates or outlived another task
- it adds an option because two people could not decide

Work on the factory itself counts as progress only when it removes a failure you can name. Otherwise it displaces the product.

A short backlog that is true is better than a complete one. When you rank a new task first, say which task it displaces.
