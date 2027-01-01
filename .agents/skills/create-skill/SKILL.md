---
name: create-skill
description: "Turn repeated friction into a check, or into a short skill edit that a blinded comparison supports. Use when you add, change, or cut a file in .agents/skills, or when the same correction comes up twice."
---

# Create or change a skill

Start from friction that happened. `factory friction --list` shows corrections by count. One occurrence is an incident. Two are a reason to act.

## Ask whether it should be a check

Could a type, a lint, a test, or a gate check catch the mistake? If so, build that and stop here. A check holds every time and costs no context. A skill holds judgment that no check can express.

## Write the smallest edit

- Write the rule so that an agent can decide a case the text never names. Leave out the incident that caused it.
- Say what to do and why. An agent that knows the reason can handle the exception.
- Edit an existing skill before you add one. Every description loads in every conversation.
- Cut anything that a capable agent already does without being told.
- Write the description as the situations in which to open the skill, in the words a person would use.

## Prove it

Write the cases before the edit, in `evals/<skill>/<case>/`. Build a case from the real failure: an ordinary request, the project files, and a `grade.py` that checks what the agent produced. Check that an agent without the edit fails some of the time. A case that always passes or always fails cannot show a difference.

Run `factory skill eval NAME`. It gives the old and new versions the same request and decides by a rule that was fixed in advance. Longer text must show a gain. Shorter text must show no loss.

Read the outputs yourself, because a grader can reward the wrong thing. An inconclusive result is not a pass. Make the edit stronger, add a case that shows the difference, or drop the edit. Do not repeat a run until it passes.

## Cut it again

Run `factory skill ablate NAME` and remove the sections whose removal costs nothing. When a model changes, run the comparison again. The new model may no longer need the rule.
