# Fast development with agents

[All studies](../README.md) · 26 December 2026

Agents write most of Snowblocks, and one person directs them. This study asks which checks, tests and instructions are worth their time at that size, before anyone else uses the product.

1. **A close example.** [T3 Code](t3code.md) is a self-hosted server with several clients, built largely by agents. It checks changed code locally, runs full suites only in CI and has twice deleted thousands of tests.
2. **Similar projects.** [How ten projects test and stay quick](projects.md) compares Rust and self-hosted projects by their tests, CI times, lints and documents.
3. **Published practice.** [What teams and studies say](practice.md) covers instruction files, checks by agents, reviewers, CI for few people and README files.

**What they agree on**

- While building, run the checks of the change. Run whole suites once, near the end.
- Release packages and desktop builds wait for a release or for a change to their own code.
- Put most tests below the browser. Keep the browser for what only a browser shows.
- Review with models from several providers, judge once, fix once, then look only at the fixes.
- Keep instructions short, one level of pointers deep. No study proves that this gives better code. The gain is upkeep and cost.

**Where they differ**

- Some teams block a merge on every test and others repair the main branch afterwards. Both work when the wait is short.
- T3 Code deletes tests boldly, but had to restore some that protected access.

Facts link to their source and "our reading" is judgment. Its recommendations are proposals and not decisions.
