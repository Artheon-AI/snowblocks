# T3 Code

[All studies](../README.md) · Read 26 December 2026

How [T3 Code](https://github.com/pingdotgg/t3code) stays fast to develop. It is a self-hosted server with web, desktop and mobile clients, mostly TypeScript, built largely by agents. Repository links are to commit [`5560c5f`](https://github.com/pingdotgg/t3code/tree/5560c5f682e047909de5552e6415d6c894ce5a02) of 26 December. **Counted** means we computed it that day from the public GitHub API.

## Numbers

| What | Value |
| --- | --- |
| CI of a pull request | median 1 min 56 s, 90% under 2 min 29 s. Counted, 299 successful first attempts of 26 December |
| Wait for a runner | median 4 s, for every Linux job. Counted, 60 of those runs |
| Runner time per run | median 15 minutes over about 15 jobs. Counted, same runs |
| Longest jobs | server shard 92 s, web tests 88 s, lint and types 54 s, Rust 13 s. Counted, medians |
| Merged on 23 December | 352 pull requests, median 64 changed lines and 2 files. Counted |
| Approval before merging | 100 of those 352 had one, 91 from a bot. Counted |
| Full desktop, CLI and server release | about 8 minutes, three to five a day. Counted, 19 to 26 December |
| Tests | 2,408 test files, 241 in a browser. Counted in the checkout |

As tests and jobs grew, more machines did not keep it fast. In samples of 25 runs, the median was 2 min 3 s on 16 September, 4 min 33 s on 19 October and 2 min 47 s on 23 December (counted).

## What an agent does before pushing

- The rule is one command, `check:changed`, and [no suite for the whole repository](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/AGENTS.md#verifying): "CI owns the full suite."
- It exists because [59% of 121 failed runs](https://github.com/pingdotgg/t3code/pull/22767) had lint, type or unused-code errors that a local run would have caught (21 October).
- It runs format, lint, types and [the tests beside the changed files](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/scripts/check-changed.ts). Following all imports was rejected: one file led to 201 test files and 6 min 43 s.
- Two days later it went from [43 s to 10 s](https://github.com/pingdotgg/t3code/pull/23581) by running steps side by side.
- Unlimited parallel steps then [froze a shared machine for over four hours](https://github.com/pingdotgg/t3code/pull/27227). Steps are now limited by cores and free memory, each with a time limit (30 October).

## Verification

- A visible change gets [one pass in a real client](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/AGENTS.md#verifying), by the main agent only. Subagents start no servers. Agents once had to ask first. That was [removed on 28 October](https://github.com/pingdotgg/t3code/pull/26637) because it blocked checks the team wanted.
- A new worktree gets [a copy of real data on first start](https://github.com/pingdotgg/t3code/pull/22744): 10.6 s the first time, 2.2 s after. A [replay provider](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/docs/operations/00_development.md#replay-provider) plays recorded agent work, so no model is paid.
- 400 [scenarios](https://github.com/pingdotgg/t3code/tree/5560c5f682e047909de5552e6415d6c894ce5a02/scripts/scenarios) drive the real app. One command shows that a scenario [fails before the fix and passes after](https://github.com/pingdotgg/t3code/pull/34007). No workflow runs the scenarios.
- **Proof is not a permanent test.** A test stays only if it catches a realistic mistake that types and lint miss, and it would [stop work for a hotfix or guards something serious](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/docs/internals/15_testing.md#what-to-test), such as access, data loss or migrations. "Zero new tests is a valid, expected outcome for narrow fixes."

## Deleting tests

| Date | Change | Measured by the authors |
| --- | --- | --- |
| [21 October](https://github.com/pingdotgg/t3code/pull/22557) | 25,928 to 14,847 tests | server suite 1,040 s to 564 s, web 132 s to 53 s |
| [11 November](https://github.com/pingdotgg/t3code/pull/34559) | a bot comments when a change adds 20 tests or more | suite had grown 41% in three weeks |
| [5 December](https://github.com/pingdotgg/t3code/pull/49319) | 20,900 of 38,122 tests removed | suite time down 46% |

Small models sorted the tests in October, with further votes where they disagreed. It cut too deep: 22 access tests came back [in review](https://github.com/pingdotgg/t3code/pull/22557), and [29 cases](https://github.com/pingdotgg/t3code/pull/24058) two days after merging.

## CI

- One required result, [`Check`](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.github/workflows/ci.yml), collects all jobs. No approval is [required](https://github.com/pingdotgg/t3code/rules/13856153), and a branch need not be up to date.
- Jobs that a change cannot affect are skipped. If that is unclear, everything runs. The Mac job runs only for native mobile code: 1 of 60 runs (counted).
- Pull requests build the app. Installers and signing [run for releases](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.github/workflows/release.yml) or [when a label asks](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.github/workflows/desktop-macos-preview.yml). Windows tests run [by hand](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.github/workflows/windows-tests.yml).
- Splitting one long job took the slowest from [112 s to 70 s](https://github.com/pingdotgg/t3code/pull/14025).
- Setup in tests cost more than tests. Each file spent about 2.25 s starting. Running four at once cut a cold shard [from 353 s to 53 s](https://github.com/pingdotgg/t3code/pull/35618).
- Caches can cost more than they save. One [saved 3 s and took 17 s to store](https://github.com/pingdotgg/t3code/pull/65056).
- Bots review code, among them [a check that asks to delete weak tests](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.macroscope/check-run-agents/test-signal.md). Its result is neutral, so it does not block.

## What the team says

- Theo Browne, video of 9 November, [at 37:04](https://www.youtube.com/watch?v=GtJKFhztgdM&t=2224s): "If your CI is too slow or it takes too much RAM and CPU to use, you become heavily limited by how much you can parallelize the work."
- Same video, [at 39:05](https://www.youtube.com/watch?v=GtJKFhztgdM&t=2345s), on the October deletion: "we've had no regressions that any of the deleted tests would have caught. I think of the 11,000 tests, I brought back four of them total." The repository shows more restored.

Quotes from videos come from automatic captions. The next posts were read through a search tool, not on X itself:

- Julius Marminge, [24 December](https://x.com/jullerino/status/2136177692064325817): "Just merge when the PR is green, if it causes main to go red cause it wasn't fully up to date before merging fix it retroactively".
- Theo Browne on a Rust project, [12 October](https://x.com/theo/status/2109457361622708459): "I moved all my build and test commands for ts-rust off my machines and onto Blacksmith runners which helped a lot."

He says he [invested in Blacksmith](https://x.com/theo/status/2130189352970100952), which runs this CI and [sponsored](https://www.youtube.com/watch?v=DkNUoPbqdQ4&t=99s) the December video. **Hearsay:** summaries repeat a drop from 14 to 2.5 minutes. [The post](https://x.com/theo/status/2136219259483435125) says "one of my projects", without a name.

## Our reading

**Carries over to a Rust server, a web client and one developer**

1. One command for changed code, the same mapping in CI, and full suites only there or once per spec.
2. A bar for keeping tests, and one cleanup with a second look at access, data and migrations.
3. Ready data and a free stand-in for models, so that trying the app takes seconds.
4. Release packages and Macs away from pull requests.
5. Measure where a suite waits before adding machines. Setup is the first suspect.
6. Merge when green and repair main afterwards, while nobody else depends on it.

**Does not carry over**

- Fifteen parallel jobs, a private test cache and rented runners answer hundreds of merges a day. One developer gains less.
- Ten-second checks. Their Rust job covers three small helper programs and [does not run Clippy](https://github.com/pingdotgg/t3code/blob/5560c5f682e047909de5552e6415d6c894ce5a02/.github/workflows/ci.yml). It says nothing about compiling a large server.
- Shipping every feature on every client at once.

**Not known.** We found no count of faults that reached users because of fewer tests.
