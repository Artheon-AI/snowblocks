import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

type Step = {
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
  /** Steps that run side by side. */
  parallel?: Step[];
  background?: boolean;
};
type Job = {
  if?: string;
  needs?: string | string[];
  uses?: string;
  permissions?: unknown;
  environment?: unknown;
  steps?: Step[];
};
type Workflow = { on: Record<string, unknown>; permissions: unknown; jobs: Record<string, Job> };

const folder = ".github/workflows";
const main = { branches: ["main"] };
const pullRequest = { types: ["opened", "reopened", "ready_for_review", "synchronize"] };
/** What starts each of them. A change of a trigger is a change here too. */
const triggers: Record<string, unknown> = {
  "ci.yml": { pull_request: pullRequest, workflow_call: null },
  "cache-refresh.yml": { push: main },
  "release.yml": { push: { tags: ["v*"] }, workflow_dispatch: null },
};
/** The only jobs that may do more than read, and the one step that gets each secret. */
const protectedJobs: Record<
  string,
  { environment: string; permissions?: object; secrets: string[] }
> = {
  "release.yml / sign": {
    environment: "release-key",
    secrets: ["SNOWBLOCKS_SIGNING_KEY", "SNOWBLOCKS_SIGNING_PASSWORD"],
  },
  "release.yml / publish": {
    environment: "release",
    permissions: {
      contents: "write",
      packages: "write",
      "id-token": "write",
      attestations: "write",
    },
    secrets: ["SNOWBLOCKS_TAP_KEY"],
  },
};

const secretsIn = (part: unknown) =>
  [...JSON.stringify(part).matchAll(/\bsecrets\s*(?:\.\s*(\w+)|\[|:)/gi)].map(([, name]) => name);
/** Every step, also those that run side by side. */
const stepsOf = ({ steps = [] }: Job) => steps.flatMap((step) => step.parallel ?? step);
const needsOf = ({ needs = [] }: Job) => [needs].flat();

assert.deepEqual(
  readdirSync(folder).toSorted(),
  Object.keys(triggers).toSorted(),
  "Every workflow has its trigger in this check",
);
for (const [file, on] of Object.entries(triggers)) {
  const workflow = Bun.YAML.parse(readFileSync(`${folder}/${file}`, "utf8")) as Workflow;
  const pr = file === "ci.yml";
  const saves = file === "cache-refresh.yml";
  const release = file === "release.yml";
  if (saves) {
    assert.deepEqual(Object.keys(workflow.on), ["push"], `${file}: unexpected trigger`);
    const { branches } = workflow.on["push"] as typeof main;
    assert.deepEqual(branches, main.branches, `${file}: run only for main`);
  } else assert.deepEqual(workflow.on, on, `${file}: unexpected trigger`);
  assert.deepEqual(
    workflow.permissions,
    { contents: "read" },
    `${file}: use read-only permissions`,
  );

  const { jobs, ...top } = workflow;
  assert.deepEqual(secretsIn(top), [], `${file}: no secret for all jobs`);
  for (const [name, job] of Object.entries(jobs)) {
    const label = `${file} / ${name}`;
    const known = protectedJobs[label];
    assert.deepEqual(job.permissions, known?.permissions, `${label}: inherit permissions`);
    assert.equal(job.environment, known?.environment, `${label}: unexpected environment`);
    // Of one step each, so that nothing else in the job can read them.
    assert.deepEqual(secretsIn(job), known?.secrets ?? [], `${label}: unexpected secret`);
    const holders = stepsOf(job).filter((step) => secretsIn(step.env ?? {}).length);
    assert.equal(holders.length, known ? 1 : 0, `${label}: one step gets the secrets`);
    if (known) {
      assert.deepEqual(
        secretsIn(holders[0]!.env),
        known.secrets,
        `${label}: only as its variables`,
      );
      assert(!holders[0]!.uses, `${label}: no action gets a secret`);
      const condition = job.if ?? "";
      for (const part of [
        "github.event_name == 'push' && github.ref_type == 'tag'",
        ...needsOf(job).map((before) => `needs.${before}.result == 'success'`),
      ])
        assert(condition.includes(part), `${label}: run only if ${part}`);
      assert(!condition.includes("||"), `${label}: all of it has to hold`);
    }
    if (pr) assert(job.if?.includes("!github.event.pull_request.draft"), `${label}: skip drafts`);
    if (job.uses)
      assert.equal(job.uses, "./.github/workflows/ci.yml", `${label}: unknown workflow`);

    for (const { uses, with: inputs } of stepsOf(job)) {
      if (!uses) continue;
      assert.match(uses, /@[0-9a-f]{40}$/, `${label}: pin ${uses} to a full commit`);
      if (uses.startsWith("actions/checkout@")) {
        assert.equal(
          inputs?.["persist-credentials"],
          false,
          `${label}: disable credential persistence`,
        );
      }
      if (uses.startsWith("jdx/mise-action@")) {
        assert.equal(inputs?.persist_github_token, false, `${label}: disable token persistence`);
        assert.equal(inputs?.cache_save, saves, `${label}: only the refresh may save Mise caches`);
        if (release) assert.equal(inputs?.cache, false, `${label}: a release uses no cache`);
      }
      if (uses.startsWith("Swatinem/rust-cache@")) {
        assert(!release, `${label}: a release uses no cache`);
        assert.equal(
          inputs?.["save-if"],
          String(saves),
          `${label}: only the refresh may save Rust caches`,
        );
      }
    }
  }
  if (!release) continue;
  for (const [name, { steps = [] }] of Object.entries(jobs)) {
    assert(
      !steps.some((step) => step.parallel || step.background),
      `${file} / ${name}: a release takes its steps in order`,
    );
    const got = steps.findIndex(({ uses }) => uses?.startsWith("actions/download-artifact@"));
    if (got < 0) continue;
    // Any job of the run could have replaced the files.
    const next = steps[got + 1]!;
    assert.match(
      next.run ?? "",
      /sums\.ts check|sha256sum --check/,
      `${file} / ${name}: check first`,
    );
    assert.match(
      Object.values(next.env ?? {}).join(),
      /needs\.(build|join)\.outputs\./,
      `${file} / ${name}: compare with what the job before said`,
    );
  }
  const others = Object.keys(jobs).filter((name) => name !== "publish");
  assert.deepEqual(
    needsOf(jobs["publish"]!).toSorted(),
    // `build` is what `join` needs.
    others.filter((name) => name !== "build").toSorted(),
    `${file}: publish waits for every other job`,
  );
  assert(needsOf(jobs["join"]!).includes("build"), `${file}: join waits for every build`);
  const signs = (jobs["sign"]!.steps ?? []).flatMap(({ uses }) => uses ?? []);
  assert(
    signs.every((uses) => /^actions\/(up|down)load-artifact@/.test(uses)),
    `${file}: sign runs no code of ours and no action but those of GitHub for files`,
  );
}
