# Coding standards

For whoever reviews a change. Formatting, types and lint rules are checked by `just check` and need no comment here.

## A file that comes apart

- After a split each part has a name that says what it is, and can be read without the others. If the parts only hand the same state back and forth, it was one thing and stays whole.
- A commit that splits or moves code changes nothing else, so that nobody has to look for a change among the moves. Whatever else needs repair is a commit of its own.
- An exception from the length says why the file is one thing. That a split is work is no reason.

## Tests that fail for the right reason

- A check that something did not happen waits until it could have happened. For late and lost answers use `nextRequest` in [support.mts](apps/web/test/support.mts), which waits until the page has handled the answer.
- A test waits until enough has happened. A time limit only ends a run that hangs.
- A new protection of access, of saved data or against changes at the same time is removed once on purpose, to see its test fail. Nothing else needs this. Only the expected assertion counts, beside a run with the protection in place that passes. A refused connection or a timeout somewhere else proves nothing.
- When the test still passes without the protection, strengthen the test, or show which second protection covers the case. It is never a reason to delete the protection.
- A test that needs what a person does not have, such as a certificate or a changed header, has found a fault, which is reported before anybody works around it.

## A new browser journey

- Prove a rule where it is enforced. Access, limits, conflicts and races belong in tests of the API or the database, and what one component shows belongs in a component test.
- Add a journey only when a person would lose something and neither of those would notice, for example an edit, a session or their place, or when they would see what is not theirs. Say in the pull request why the others miss it.
- First look for a journey that passes the same place, and add a step there. Its other steps are not repeated for another width, theme or browser engine, unless the failure needs that one.
- A step first waits for what a person would see before doing it. It uses Playwright's own actions, which respect read only.
- Screenshots, themes, widths and measurements are looked at by hand. They are not permanent tests.

## Screens that follow the data

- A panel or dialog keeps an ID and derives the rest from current data. A copy outlives the change that made it wrong.
- A control that disappears hands on the keyboard first, with [focus.ts](apps/web/src/lib/focus.ts). Tests wait for the focus instead of reading it once.

## What nobody could tell

- What could not be read is an answer of its own, in all code and in what people see: never no, none, done or up to date.
- A change without an answer has an unknown outcome, and the screen says so. [refusal.ts](apps/web/src/lib/refusal.ts) decides what counts as a refusal.
