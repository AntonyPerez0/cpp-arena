---
name: empirical-research
description: "Research a new ask or idea against the project's principles, goals, and skills, then run the smallest experiment that could change the decision. Use for /empirical-research, or when someone proposes an idea or approach whose value a run could settle."
---

# Empirical research

Turn a new ask or idea into a decision backed by something you ran. The output is the decision plus a throwaway artifact, not shippable code.

## 1. Name the decision

Restate the ask, the decision this research exists to make, and the premise the idea rests on. If no result could change what happens next, say so and stop.

## 2. Check what is already known

Read `brain/principles.md`, `brain/goals.md`, `brain/decisions.tsv`, and the skills that match the ask. If the project has none, say so and work from the operator's stated goal.

Say which goal the idea serves, which principles it follows or breaks, which skill already covers it, and what has been tried and didn't hold. Push back if the premise is wrong. When the idea breaks a principle, write down what the principle assumes and test that too.

Search for prior art when the design space is open. Read the original source, and say what carries over and where the analogy breaks. Cut any claim you can't confirm.

## 3. Write the experiment before you run it

Don't change these after you see a result:

- **Hypothesis.** Name the mechanism that would make the idea work, not "this might help".
- **Baseline.** What the project does today, and how much that varies between runs.
- **Deciding result.** The observation that would come out differently if the idea were wrong.

## 4. Run it, then try to break it

Build the smallest script that exercises the riskiest unknown, in a scratch directory outside production source. Compare the idea with the baseline and with one option the operator didn't ask for. Change one thing at a time. Measure the end-to-end path a user waits on with realistic data, not a proxy or a self-report.

Show that the check fails on a case that should fail. Then look for what else could have produced the result, and rule each one out with a run. When something passes too easily, suspect the observation method before the system.

To test a prompt, skill, or principle, set the keep rule first. Give fresh agents the same ordinary request, three with the change and three without. Give each its own copy of the project, without the answer, the grading checks, later git history, or the other runs. Never tell them it's a test. Grade what they built, not what they say they followed, and read every output yourself.

## 5. Decide and record

Judge the hypothesis, not your recommendation. VERIFIED means it held, NOT VERIFIED means the run went against it, and INCONCLUSIVE means the run couldn't tell. A difference inside the noise is inconclusive, and inconclusive is not a pass. Label each claim measured, inferred, or guess.

Never ask the operator a question a run could answer. Leave them the product and preference calls and anything that can't be undone. If the result contradicts a principle or goal, propose the edit and wait for approval.

Append a row to `brain/decisions.tsv` with the columns `ts`, `phase`, `decision`, `why`, `evidence`, and `result`. In `result`, write the hypothesis next to its verdict. Log negative results too. A wrong call gets a new row that supersedes it.

**Reply:** your recommendation, then the hypothesis and its verdict, the evidence for each option, the principles and goals it touched, the scratch path, and what is still unproven.
