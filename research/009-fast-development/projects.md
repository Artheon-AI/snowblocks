# How ten projects test and stay quick

[All studies](../README.md) · Read 26 December 2026

Ten active projects that share our shape or parts of our stack, read in their repositories. Links go to the commit that was read. Facts come first. **Our reading** is judgment.

**How the numbers were made.** Tests are counted by text search, so a test that runs in a loop counts once and generated cases do not count. Times are the median from start to end of successful first attempts among the latest 100 runs on GitHub. "Must pass" is what GitHub shows to the public.

## Comparison

| Project | Tests in the source | Database in tests | Tests in a real browser | Pull request, minutes | Must pass | Clippy | Words: README, agent file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **rust-analyzer** (Rust) | 8,470 | none, all in memory | none | [8.9](https://github.com/rust-lang/rust-analyzer/actions/workflows/ci.yaml) | one summary check, then a merge queue | default groups, few extras | 236, [489](https://github.com/rust-lang/rust-analyzer/blob/7a25ec2e3a7927483fe7a61937c6dbc4c47ed87c/AGENTS.md) |
| **uv** (Rust CLI) | 6,030 | none | none | [18.6](https://github.com/astral-sh/uv/actions/workflows/ci.yml) with benchmarks, tests alone 3.7 | one summary check | [pedantic, 18 exceptions](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/Cargo.toml#L444-L478) | 1,080, [640](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/AGENTS.md) |
| **Zed** (Rust desktop, axum server) | 11,360 | SQLite, and a new PostgreSQL database [per test](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/crates/collab/tests/integration/db_tests.rs#L70-L95) | none | [11.5](https://github.com/zed-industries/zed/actions/workflows/run_tests.yml) | two checks, then a merge queue | [style lints off](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/Cargo.toml#L1029-L1040) | 300, [1,816](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/AGENTS.md) |
| **crates.io** (axum, PostgreSQL) | 1,530 Rust, 720 web | one schema per test, [copied from a template](https://github.com/rust-lang/crates.io/blob/3c0ba0debe77253c5ce7cd04d44cf221385d5cb6/crates/crates_io_test_db/src/lib.rs#L30-L46) | 354, against a mocked API | [4.2](https://github.com/rust-lang/crates.io/actions/workflows/ci.yml) | five checks | default, few extras | 477, [1,363](https://github.com/rust-lang/crates.io/blob/3c0ba0debe77253c5ce7cd04d44cf221385d5cb6/AGENTS.md) |
| **Windmill** (axum, SQLx, PostgreSQL) | 5,260 Rust, 6,050 TypeScript | [`sqlx::test`](https://github.com/windmill-labs/windmill/tree/8321de572d2dacda385decd5179e3004d09834f2/backend/tests) on 1,663 tests, with fixtures | 7, not in CI | [25.6](https://github.com/windmill-labs/windmill/actions/workflows/backend-test.yml) for the server | a rule exists, its checks are not shown | not in CI | 2,085, [4,204](https://github.com/windmill-labs/windmill/blob/8321de572d2dacda385decd5179e3004d09834f2/AGENTS.md) |
| **Atuin** (axum, SQLx) | 5,500 | SQLite in memory, one shared PostgreSQL | none, 14 files drive the finished program | not public | nothing shown | [pedantic and nursery](https://github.com/atuinsh/atuin/blob/1c0ee691f91544d0debcaef1bf234ca9e5eb602d/AGENTS.md#L92) in the main crate | 684, [1,554](https://github.com/atuinsh/atuin/blob/1c0ee691f91544d0debcaef1bf234ca9e5eb602d/AGENTS.md) |
| **Yaak** (Tauri, React) | 1,180 Rust, 1,400 TypeScript | SQLite in memory | none | [13.6](https://github.com/mountain-loop/yaak/actions/workflows/ci.yml) | nothing shown | not in CI | 560, [130](https://github.com/mountain-loop/yaak/blob/4be7e84886d7b550ffaf8a1dd061acd5932ae2d2/.claude/rules.md) |
| **Immich** (self-hosted) | 4,260 | one container, [a copy of a template](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/server/test/utils.ts#L529-L544) per suite | 14 against the real server, 352 with a mocked API | [9.9](https://github.com/immich-app/immich/actions/workflows/test.yml) | 27 checks | no comparison | 508, [328](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/AGENTS.md) and one per folder |
| **Twenty** (CRM, React, PostgreSQL) | 43,600 | one seeded database per machine, 24 machines | 8 | [11.2](https://github.com/twentyhq/twenty/actions/workflows/ci-server.yaml) for the server | 12 checks, then a merge queue | no comparison | 807, [972](https://github.com/twentyhq/twenty/blob/f5b9b753230566e69a96720022de68c44e2c4b96/AGENTS.md) |
| **Documenso** (self-hosted, React) | 2,060 | one seeded database per machine | 951, and 615 of the API with the same tool | [9.4](https://github.com/documenso/documenso/actions/workflows/e2e-tests.yml) | nothing shown | no comparison | 1,124, [895](https://github.com/documenso/documenso/blob/1af80278910157ec04783552cfeafd2ce017fbad/AGENTS.md) |
| *Snowblocks* | 418 Rust, 217 TypeScript | one new PostgreSQL, a business per test | 69 against the real server | 12 to 17 | two checks | pedantic, and no `unwrap` | 10,745, [1,352](https://github.com/Artheon-AI/snowblocks/blob/a31701df/AGENTS.md) |

uv, Zed, Windmill, Atuin and Documenso rent faster machines than GitHub's free ones, so their minutes are not ours.

## What most of them share

**1. The weight is below the browser.** Eight of the ten have no browser test against a real server that blocks a pull request. Where a browser is used, there are two ways:

- **A mocked API.** crates.io runs its 354 tests [without a server](https://github.com/rust-lang/crates.io/blob/3c0ba0debe77253c5ce7cd04d44cf221385d5cb6/e2e/helper.ts), in 3.2 minutes. Immich runs 352 against the production build and [explains when to use which layer](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/web/AGENTS.md#L22-L32). Only 14 tests need the real server.
- **The real thing, on many machines.** Documenso forbids mocks and [splits its tests](https://github.com/documenso/documenso/blob/1af80278910157ec04783552cfeafd2ce017fbad/.github/workflows/e2e-tests.yml#L40-L62) over seven machines. It notes that its tests of the API run about ten times faster than those of the screens.

**2. A server change does not start everything.**

- crates.io picks [by path](https://github.com/rust-lang/crates.io/blob/3c0ba0debe77253c5ce7cd04d44cf221385d5cb6/.github/changed-files.yml). A server change runs all server tests and no browser test.
- Immich does the same. A server change runs unit tests, database tests and tests of the API. The [browser tests](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/.github/workflows/test.yml#L635) wait for a change of the web client or of themselves.
- Zed asks Cargo which crates depend on the changed one and [tests only those](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/.github/workflows/run_tests.yml#L55-L115). A changed lockfile, toolchain or workflow runs everything.
- Documenso and Yaak always run everything.

**3. The release has its own time.** uv builds release files on a pull request [only when files of the release changed or somebody sets a label](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/.github/workflows/plan.yml#L263). Its macOS tests and tests with foreign systems run [after the merge or with a label](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/.github/workflows/plan.yml#L277-L279). Yaak builds packages [on a tag](https://github.com/mountain-loop/yaak/blob/4be7e84886d7b550ffaf8a1dd061acd5932ae2d2/.github/workflows/release-app.yml), which takes 41 minutes. Zed builds nightly packages twice a day. None installs its packages on clean systems for every change. Immich and Documenso do build their container image each time.

**4. Databases are shared, data is not.** Nobody in the table starts a PostgreSQL server for each test. They start one and give each test or suite a database, a schema or a business of its own. PocketBase, which uses SQLite, [copies a folder of test data](https://github.com/pocketbase/pocketbase/blob/7f2773ec234b62d0b80ca47c508397cb3d0da3ea/tests/app.go#L94-L115) for each test.

**5. Slow tests are marked.**

- rust-analyzer [skips slow tests locally](https://github.com/rust-lang/rust-analyzer/blob/7a25ec2e3a7927483fe7a61937c6dbc4c47ed87c/crates/test-utils/src/lib.rs#L394-L410) and runs them in CI. Its guide says why there are few at the outer edge: [typed messages rarely go wrong there](https://github.com/rust-lang/rust-analyzer/blob/7a25ec2e3a7927483fe7a61937c6dbc4c47ed87c/docs/book/src/contributing/architecture.md?plain=1#L394-L398).
- uv [ends any test after two minutes](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/.config/nextest.toml#L4-L6) and reports those over ten seconds.
- Atuin builds its tests [once, then splits them by past time](https://github.com/atuinsh/atuin/blob/1c0ee691f91544d0debcaef1bf234ca9e5eb602d/.buildkite/pipeline.yml#L14-L19). Some run only [at night](https://github.com/atuinsh/atuin/blob/1c0ee691f91544d0debcaef1bf234ca9e5eb602d/.buildkite/pipeline.yml#L422-L446).

**6. Short README, short instructions.** The READMEs have 236 to 2,085 words: what it is, how to install it, links. The rest is in a contributing guide or `docs/`.

## What the quickest do differently

- **They keep tests free of input and output.** rust-analyzer's tests [use no standard library](https://github.com/rust-lang/rust-analyzer/blob/7a25ec2e3a7927483fe7a61937c6dbc4c47ed87c/docs/book/src/contributing/architecture.md?plain=1#L412-L414), for speed. Its founder writes that slowness comes from [disk, network, processes and a few slow outliers](https://matklad.github.io/2021/05/31/how-to-test.html), not from testing much code at once (31 May 2021).
- **They treat CI time as a number to defend.** The same author reported [8 minutes for rust-analyzer](https://matklad.github.io/2021/09/04/fast-rust-builds.html) on 4 September 2021. Today it is 8.9.
- **They write the expected result into the test.** uv, crates.io and rust-analyzer use snapshots of the output. uv tells agents to [prefer tests of the whole command](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/AGENTS.md) and to run single tests instead of the suite.
- **They let a machine search for races.** Zed plays [random actions of several people](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/crates/collab/tests/integration/random_project_collaboration_tests.rs#L36-L43) a hundred times and saves the plan that failed.
- **They do not repeat work in the queue.** Zed's [merge queue skips the tests](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/.github/workflows/run_tests.yml#L374-L378) that already passed on the pull request, and takes 3.5 minutes.
- **They move the browser behind the merge.** Twenty runs its [few browser tests on `main`](https://github.com/twentyhq/twenty/blob/f5b9b753230566e69a96720022de68c44e2c4b96/.github/workflows/ci-main.yaml#L33-L39), 11 minutes, and on a pull request [only with a label](https://github.com/twentyhq/twenty/blob/f5b9b753230566e69a96720022de68c44e2c4b96/.github/workflows/ci-e2e-main.yaml#L22-L32).

**Where they disagree.** The founder of rust-analyzer holds that a check too unreliable for the merge gate [should be removed](https://matklad.github.io/2024/03/22/basic-things.html) (22 March 2024). Twenty, uv and Atuin keep checks outside the gate. He also advises a one-page README.

## Instructions for agents

- The files have 130 to 4,204 words. Common: the command for one test, rules that differ from habit, generated files, traps.
- Zed sets a bar for new rules: [not obvious, met more than once, specific enough](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/AGENTS.md#L164-L190). It wants "traps to avoid", not "maps to follow".
- Windmill keeps a [table in a separate page](https://github.com/windmill-labs/windmill/blob/8321de572d2dacda385decd5179e3004d09834f2/docs/validation.md): what changed, which command, how long it takes. It also says when to write no test, such as for a pure change of the screen.
- Documenso asks for [few tests of high value](https://github.com/documenso/documenso/blob/1af80278910157ec04783552cfeafd2ce017fbad/AGENTS.md#L64-L72), the happy path and the hostile one.
- Windmill asks agents to [use the changed path in the running product](https://github.com/windmill-labs/windmill/blob/8321de572d2dacda385decd5179e3004d09834f2/AGENTS.md#L12-L24), since types prove little.

## What is unusual about Snowblocks

| Ours | In the ten |
| --- | --- |
| **69 browser journeys** | The number is small beside Documenso. The balance is unusual: 69 journeys on 635 smaller tests, each with a PostgreSQL of its own, and no mocked layer. |
| **Everything for one server file** | [Our rules](https://github.com/Artheon-AI/snowblocks/blob/a31701df/scripts/affected.ts) also start the desktop app and install release packages. No project does this. |
| **Tests of our own scripts, on every change** | Zed and uv lint theirs. Twenty tests its tools [only when they change](https://github.com/twentyhq/twenty/blob/f5b9b753230566e69a96720022de68c44e2c4b96/.github/workflows/ci-utils-test.yaml). |
| **Breaking a protection by hand to see its test fail** | No guide we read asks for it, and none has a tool for it. rust-analyzer asks for [a failing test before a fix](https://github.com/rust-lang/rust-analyzer/blob/7a25ec2e3a7927483fe7a61937c6dbc4c47ed87c/AGENTS.md), uv for [the reason why a test would fail](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/agents/prompts/pull-request-code-quality-review.md#L65) without it. |
| **A table of rules and their checks in AGENTS.md** | None has one. Ours is half of the file. |
| **No `unwrap` anywhere in product code** | One small crate of Atuin has this lint. uv and Zed only ask for it in words. |
| **SQL only through approved functions** | Not unusual: Atuin [forbids `sqlx::query`](https://github.com/atuinsh/atuin/blob/1c0ee691f91544d0debcaef1bf234ca9e5eb602d/clippy.toml#L62-L74) in the same way. |

## Our reading

**Adopt now**

1. A server change runs the server's tests, the database tests, the CLI and a small fixed set of journeys. A block adds its own.
2. Release packages and the desktop app run when their files change, and before a release.
3. All journeys run once per spec, not per ticket.
4. Tests of our scripts run when scripts change.
5. The README becomes one page. AGENTS.md keeps what no check can say, and a short table: what changed, which command, how long.
6. New behavior is tested at the API first. A browser journey is for what only a browser shows: two people at once, a restart, a lost connection.

Keep pedantic Clippy and the ban on `unwrap`: on our Mac the answer comes two seconds after a change. Keep the shared PostgreSQL: the database tests take ten seconds.

**Note for V1**

- A layer of browser tests with a mocked API, as Immich and crates.io have it.
- One summary check and a merge queue, once several people merge.
- A nightly run for slow tests and other systems.
- Random actions of several people for saving and live updates, as in Zed.

## Not verified

- Rules of a branch can be private, so "nothing shown" does not mean that nothing blocks a merge.
- Atuin runs its tests on another service. Only its nightly run is visible, at six to seven minutes.
- We did not measure how many faults each layer finds, in their projects or in ours.
