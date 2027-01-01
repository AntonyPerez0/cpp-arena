---
name: design-principles
description: "Decide by this project's durable principles, name the choice each one changed, and distill new ones from the operator's corrections. Use for /design-principles, before a design or product choice in a project that has brain/principles.md, or when the operator corrects the same kind of choice twice."
---

# Design principles

Make this project's decisions the way the operator would, from principles they approved. `brain/principles.md` is the index and names when each one applies. Each principle is one file in `brain/principles/`. If there is no index, start at "Distill new ones".

## Decide with them

Read the index, then read in full any principle you apply. In your reply, name each principle that shaped a decision and the specific choice it changed. Cite only principles whose file you read this session. If two conflict, say which one you followed and what the other would have chosen.

When no principle settles a choice, run something that would. Ask the operator only about product or preference calls no experiment can settle, and before anything that can't be undone. Otherwise choose, then say what you chose and why. When you ask the same kind of question twice, propose the principle that would have answered it.

## Distill new ones

Read commits, reverts, review comments, agent instruction files, and this conversation for choices the operator made or corrected. Keep their words. If the project has no history yet, ask which earlier project to read. Then ask one or two questions with concrete options about what the history doesn't show.

Keep a candidate only if it:

- came up twice, or the operator stated it as a rule
- will still hold in six months
- would change what a future agent does
- doesn't follow from a principle already in the index

What a type, lint, or test could enforce goes to the backlog as a check, not into prose.

Write each one in 10 to 20 lines. Open with "Apply when", state the rule, and end with the sign that it was skipped. Write the idea, not the incident, so an agent can derive the call in cases the text never names.

Present Accepted (principle, evidence), Rejected (reason), and Backlog, and wait for approval before you add, reword, merge, or delete a principle. Update the index in the same change, and keep one line in the agent instruction file that points at it.

## Prove them

Test a principle with the [empirical-research](../empirical-research/SKILL.md) skill on past operator decisions it wasn't drawn from. It passes when agents who read it choose what the operator chose more often than agents who didn't. Report how often each side matched, so the operator can decide which calls to hand over.

Merge the narrower of two that overlap into the broader. Drop one that fails its test or guards against a mistake that can't happen anymore.
