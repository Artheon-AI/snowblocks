---
name: verify-snowblocks
description: Use the running Snowblocks app as its people would, to check that a feature works, reproduce a bug or show a change. Has a page for each feature with how to reach it, drive it and prove it.
---

# Verify Snowblocks

Work from the root of your own checkout. Each checkout has its own address, database and record.

## 1. Start

Run `just stop`, then `just fresh` in the background with its output in a file, then `just snowblocks dev doctor --wait 120`. Without the stop, an instance that already runs stays and is reported as ready. A new worktree needs `just setup` once before.

`just fresh` deletes this checkout's development database. When someone's data in it matters, use `just dev`, which keeps it.

Ready is `"state": "ready"`. Any other answer names the next command. The answer also has `web`, the address for a browser, or null when no web client runs. Ask `just snowblocks dev doctor` again whenever something surprises you, and after each change to the server, which needs `just stop` and then `just dev` (keeps the data) or `just fresh`.

## 2. Find the page

[features/README.md](features/README.md) lists the features. Read the page of the one you check before you drive it. Its commands expect a fresh seed.

## 3. Act as people

`just snowblocks dev people` lists who the seed made and what they could do then. It does not follow later changes. `workspace list --as NAME` and `member list` read how it is now. Then name a person and a workspace:

```sh
just snowblocks block edit HubSpot --name "Sales CRM" -w Tidewell --as nora
```

`just snowblocks --help` lists the commands that people have, and `--help` after one shows what it takes. `api` runs any operation by its name, for what has no command yet.

You read JSON, because your shell is no terminal. When a change is about the text that people read, look at that too: `script -q /dev/null just snowblocks block list -w Tidewell --as nora` on macOS, `script -qec "COMMAND" /dev/null` on Linux.

**In a browser**, use the tool you have and open `web` from the doctor. Sign in through the form with a name from `people`. Find controls by their role and name, which the pages give in **bold**, and match names exactly: Save is also a part of Use saved name. Give each person a browser session of their own, because the tabs of one browser share the sign-in. If your tool has too few, `localhost` in place of `127.0.0.1` gives a second sign-in in the same browser.

**The password** of everyone is in `apps/cli-dev/src/seed/people.rs`. Pages that need it use this function. Define it in the same shell:

```sh
password() { sed -n 's/.*PASSWORD: &str = "\(.*\)";/\1/p' apps/cli-dev/src/seed/people.rs; }
```

## 4. Prove it

- Follow the way a person takes, in the browser too when the change is something they see.
- Look at the result as someone else: a second member sees it, and who may not do it is refused.
- Read it again from the server, with a list command or after a reload. For what has to last, run `just stop` and `just dev`, then read it once more.

| Exit code | It means |
| --- | --- |
| 0 | The app did it |
| 1 | The app refused, with its reason in `error`, or `doctor` found something wrong |
| 2 | Not checked: nothing was run, or nobody knows what became of it. `next` says what to do |

`.data/snowblocks/record.jsonl` keeps every call with its answer and without secrets. Put screenshots in `.data/evidence/`. Git ignores both, and they survive the cleanup.

Report what you did, what happened, and what you could not check.

## 5. Clean up

Run `just stop`, close the browser sessions you opened, and end other processes by the ID you noted when you started them. Done is when `just snowblocks dev doctor` says `not_running` and `git status` shows only what you meant to change.

## What misleads

- In zsh, options kept in one variable arrive as one word. Write them out.
- Commands under `api` that only confirm answer `null` with exit code 0.
- `workspace transfer`, `leave` and `delete` and `member remove` end with `not_confirmed` until `--confirm` has the name. The answer says what would happen.
- A person without access to a workspace is sent with its real IDs, so a refusal comes from the access rule.
- `--as` works only in the instance of this checkout. It keeps one session for each person. After a new password or a revoked session it answers `unauthorized`, also for seeded people. Sign in again with `api signIn`.
- Six wrong passwords in a minute lock an account for a minute.
- After a workspace, block or person was renamed, only the new name works.
- After `just fresh` a browser that knew the old instance says **This address now serves a different instance**. That is right. **Use this instance** goes on, then sign in again.

When a page is wrong or misses something that cost you time, correct the page, unless you were asked to leave the fixing to someone else.
