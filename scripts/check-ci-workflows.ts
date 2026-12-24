import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Workflow = {
  on: { pull_request?: { types: string[] }; push?: { branches: string[] } };
  permissions: unknown;
  jobs: Record<
    string,
    {
      if?: string;
      permissions?: unknown;
      environment?: unknown;
      steps: { uses?: string; with?: Record<string, unknown> }[];
    }
  >;
};

for (const file of ["ci.yml", "desktop.yml", "cache-refresh.yml"]) {
  const source = readFileSync(`.github/workflows/${file}`, "utf8");
  const workflow = Bun.YAML.parse(source) as Workflow;
  const pr = file === "ci.yml";
  const saves = file === "cache-refresh.yml";
  assert.deepEqual(
    Object.keys(workflow.on),
    [pr ? "pull_request" : "push"],
    `${file}: unexpected trigger`,
  );
  if (pr) {
    assert.deepEqual(
      new Set(workflow.on.pull_request?.types),
      new Set(["opened", "reopened", "ready_for_review", "synchronize"]),
    );
  } else {
    assert.deepEqual(workflow.on.push?.branches, ["main"], `${file}: run only for main`);
  }
  assert.deepEqual(
    workflow.permissions,
    { contents: "read" },
    `${file}: use read-only permissions`,
  );
  assert.doesNotMatch(
    source,
    /\bsecrets\s*(?:\.|\[)/i,
    `${file}: keep verification credential-free`,
  );

  for (const [name, job] of Object.entries(workflow.jobs)) {
    const label = `${file} / ${name}`;
    assert(
      !job.permissions && !job.environment,
      `${label}: inherit permissions and avoid deployment environments`,
    );
    if (pr) assert(job.if?.includes("!github.event.pull_request.draft"), `${label}: skip drafts`);

    for (const { uses, with: inputs } of job.steps) {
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
      }
      if (uses.startsWith("Swatinem/rust-cache@")) {
        assert.equal(
          inputs?.["save-if"],
          String(saves),
          `${label}: only the refresh may save Rust caches`,
        );
      }
    }
  }
}
