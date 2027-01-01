---
name: code-review
description: "Review a change for defects that would hurt someone who runs it, and prove each one with a script. Use when you are asked to review, audit, or approve a diff, a commit, or a pull request."
---

# Code review

Decide whether this change is safe to land. Audit what the code does when it runs. Style, naming, formatting, and missing comments are not findings, so leave them out.

## Look where defects hide

Read the callers and the code around the diff before you judge a line. Then look for:

- behavior that the change removed or narrowed without saying so
- input at the edges: empty, zero, negative, duplicate, last partial batch, and non-ASCII text
- state that outlives a failure halfway through, such as a lock, a temporary file, or a half-written record
- two callers at once, a retry, or the same step run twice
- an error that is swallowed, or a fallback that hides one
- a test that would still pass if the change were reverted
- a claim in the description that the code does not back up

Compare the change with the task. Work that is missing is a defect. Work that nobody asked for is a defect only when it breaks something.

## Block only with a repro

A finding blocks only when you attach a shell script that shows the defect in this checkout. The script exits 1 when the defect is present and 0 when it is fixed. Run it before you report it.

- Assert the correct behavior through the code that a user or a caller reaches. Do not grep the source.
- Take the correct behavior from the task, the docs, or the behavior before the change, not from your own preference.
- Write one finding per defect. If two scripts fail for one cause, keep the shorter.
- If you suspect a defect and cannot reproduce it, say what you tried. It does not block.

A defect that was there before the change is one line in your notes. It does not block either.

## Stop after two rounds

In the second round, check that the first round's repros now exit 0 and read only what the fix touched. Do not open new topics. Approve when no repro fails. An approval with no findings is a normal result.
