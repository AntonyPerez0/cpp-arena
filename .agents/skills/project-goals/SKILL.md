---
name: project-goals
description: "Define how to measure the success of the project and each of its subsystems, with a check that can fail, a baseline, and what must not regress. Use for /project-goals, when a project has no agreed measure of success, or to check work against brain/goals.md."
---

# Project goals

Define how to measure the success of this project and each of its subsystems. Goals live in `brain/goals.md`, the project goal first, then one section per subsystem. If the file exists, run its checks and report where the project stands.

## Find them

Read the code, docs, issues, and history first, and only ask the operator what you cannot observe. Restate in your own words who the project is for and what problem it solves, and let the operator correct it. Start with the three to five subsystems the project goal depends on most.

## Write each one

- **Goal.** One sentence on what it does for the people who depend on it. For a subsystem, say how that serves the project goal. Leave implementation details out.
- **Check.** It must be able to pass or fail. "Make it better" isn't a check. Pick one metric with a direction and a target, or an end state someone can observe. Use the operator's numbers when given, otherwise propose a target from the baseline.
- **Command.** One repeatable command that produces the result on a realistic case, sampled enough to clear the noise. Run it on a case you know is bad and watch it fail.
- **Baseline.** Today's result, with the date and commit.
- **Must not regress.** The tests and behavior that must hold while the number moves.

Counts of pull requests, commits, or lines are not goals. If you can't measure a goal yet, list it as open. Never invent a number.

Wait for approval before you add or change a goal or a target. Keep one line in the agent instruction file that points at `brain/goals.md`.

## Hold work to them

Open each plan and final report with the goal it serves. Run that goal's command before and after the work. If a subsystem's number improves and the project's doesn't, question the subsystem's goal. Correctness and simplicity outrank the number.

When a check fails, decide whether the project regressed or the goal is out of date. Report a regression, and propose an edit for a stale goal. Never relax a target to pass.

**Reply:** each goal with its baseline, current result, and target, what regressed, and what is still open.
