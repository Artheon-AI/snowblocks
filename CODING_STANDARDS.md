# Coding standards

For whoever reviews a change. Formatting, types and lint rules are checked by `just verify` and need no comment here.

## Tests that fail for the right reason

- A check that something did not happen waits until it could have happened. For late and lost answers use `nextRequest` in [support.mts](apps/web/test/support.mts), which waits until the page has handled the answer.
- A new protection is removed once on purpose, to see its test fail. Only the expected assertion counts, beside a run with the protection in place that passes. A refused connection or a timeout somewhere else proves nothing.
- When the test still passes without the protection, strengthen the test, or show which second protection covers the case. It is never a reason to delete the protection.

## Screens that follow the data

- A panel or dialog keeps an ID and derives the rest from current data. A copy outlives the change that made it wrong.
- A control that disappears hands on the keyboard first, with [focus.ts](apps/web/src/lib/focus.ts). Tests wait for the focus instead of reading it once.
- A change without an answer has an unknown outcome, and the screen says so. [refusal.ts](apps/web/src/lib/refusal.ts) decides what counts as a refusal.
