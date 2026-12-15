import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "..");

type YamlObject = Record<string, unknown>;

type WorkflowStep = {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
};

type WorkflowJob = {
  name?: string;
  "runs-on"?: unknown;
  if?: unknown;
  needs?: unknown;
  permissions?: unknown;
  environment?: unknown;
  "timeout-minutes"?: unknown;
  strategy?: unknown;
  steps?: unknown;
};

type WorkflowDoc = {
  name?: unknown;
  on?: unknown;
  permissions?: unknown;
  concurrency?: unknown;
  jobs?: unknown;
};

const SHA_PIN_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_./-]+)?@[0-9a-f]{40}$/;

const UNTRUSTED_EXPR_PATTERNS: RegExp[] = [
  /\$\{\{[^}]*github\.event\.pull_request\.title\b/,
  /\$\{\{[^}]*github\.event\.pull_request\.body\b/,
  /\$\{\{[^}]*github\.event\.pull_request\.head\.ref\b/,
  /\$\{\{[^}]*github\.event\.pull_request\.head\.label\b/,
  /\$\{\{[^}]*github\.head_ref\b/,
  /\$\{\{[^}]*github\.event\.head_commit\.message\b/,
  /\$\{\{[^}]*github\.event\.commits\b/,
  /\$\{\{[^}]*github\.event\.issue\.title\b/,
  /\$\{\{[^}]*github\.event\.issue\.body\b/,
  /\$\{\{[^}]*github\.event\.comment\.body\b/,
];

function parseYaml(text: string, sourceLabel: string): YamlObject {
  const bunRuntime = (globalThis as { Bun?: { YAML?: { parse: (src: string) => unknown } } }).Bun;
  if (!bunRuntime?.YAML?.parse) {
    throw new Error("scripts/check-ci-workflows.ts must be executed with `bun run`.");
  }
  const parsed = bunRuntime.YAML.parse(text);
  if (!isRecord(parsed)) {
    throw new Error(`${sourceLabel}: expected top-level YAML mapping.`);
  }
  return parsed;
}

function isRecord(value: unknown): value is YamlObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function isFalseLike(value: unknown): boolean {
  return value === false || value === "false";
}

function isTrueLike(value: unknown): boolean {
  return value === true || value === "true";
}

function runDesktopRelevance(paths: string[]): string {
  const scriptPath = path.join(repoRoot, "scripts/ci-desktop-relevant.sh");
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Missing required script: ${path.relative(repoRoot, scriptPath)}`);
  }

  const input = paths.length === 0 ? "" : `${paths.join("\0")}\0`;
  const result = spawnSync(scriptPath, ["--stdin-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    input,
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `scripts/ci-desktop-relevant.sh exited with ${String(result.status)}: ${result.stderr}`,
    );
  }

  return result.stdout.trim();
}

function checkDesktopRelevanceContract(failures: string[]): void {
  const cases: Array<{ label: string; paths: string[]; expected: "true" | "false" }> = [
    {
      label: "empty diff skips desktop check",
      paths: [],
      expected: "false",
    },
    {
      label: "server-only Rust edit skips desktop check",
      paths: ["apps/server/src/main.rs", "apps/server/tests/health_api.rs"],
      expected: "false",
    },
    {
      label: "documentation and agent instruction edits skip desktop check",
      paths: ["README.md", "AGENTS.md", "docs/agents/domain.md", "research/README.md"],
      expected: "false",
    },
    {
      label: "false-prefix paths do not trigger desktop check",
      paths: [
        "docs/apps/desktop/notes.md",
        "apps/desktop-notes/README.md",
        "apps/server/Cargo.toml.bak",
      ],
      expected: "false",
    },
    {
      label: "shell metacharacters in unrelated paths are handled safely",
      paths: ["docs/$(echo pwned).md", "research/a b; echo hi.md"],
      expected: "false",
    },
    {
      label: "Tauri desktop source triggers desktop check",
      paths: ["apps/desktop/src/lib.rs"],
      expected: "true",
    },
    {
      label: "Tauri desktop config triggers desktop check",
      paths: ["apps/desktop/tauri.conf.json"],
      expected: "true",
    },
    {
      label: "shared web app triggers desktop check (bundled into desktop)",
      paths: ["apps/web/src/app.tsx"],
      expected: "true",
    },
    {
      label: "shared API client triggers desktop check",
      paths: ["packages/api-client/src/index.ts"],
      expected: "true",
    },
    {
      label: "root Cargo lockfile triggers desktop check",
      paths: ["Cargo.lock"],
      expected: "true",
    },
    {
      label: "Rust toolchain pin triggers desktop check",
      paths: ["rust-toolchain.toml"],
      expected: "true",
    },
    {
      label: "Mise tool pin triggers desktop check",
      paths: ["mise.toml"],
      expected: "true",
    },
    {
      label: "desktop check script triggers desktop check",
      paths: ["scripts/desktop-check.sh"],
      expected: "true",
    },
    {
      label: "GitHub workflow edits trigger desktop check",
      paths: [".github/workflows/ci.yml"],
      expected: "true",
    },
    {
      label: "future shared crates trigger desktop check",
      paths: ["crates/shared/src/lib.rs"],
      expected: "true",
    },
    {
      label: "mixed unrelated and desktop paths trigger desktop check",
      paths: ["README.md", "apps/server/src/main.rs", "apps/desktop/Cargo.toml"],
      expected: "true",
    },
  ];

  for (const testCase of cases) {
    const actual = runDesktopRelevance(testCase.paths);
    if (actual !== testCase.expected) {
      failures.push(
        `desktop relevance (${testCase.label}): expected '${testCase.expected}', got '${actual}' for [${testCase.paths.join(", ")}]`,
      );
    }
  }

  const mainExists =
    spawnSync("git", ["rev-parse", "--verify", "-q", "main"], {
      cwd: repoRoot,
      stdio: "ignore",
    }).status === 0;
  if (mainExists) {
    const diffOut = execFileSync("git", ["diff", "--name-only", "-z", "main...HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const changed = diffOut.split("\0").filter(Boolean);
    if (changed.some((file) => file.startsWith("apps/desktop/"))) {
      const actual = runDesktopRelevance(changed);
      if (actual !== "true") {
        failures.push(
          "desktop relevance (main...HEAD includes apps/desktop/): expected 'true', got 'false'",
        );
      }
    }
  }
}

function checkReadOnlyPermissions(
  permissions: unknown,
  label: string,
  requireContentsRead: boolean,
  failures: string[],
): void {
  if (!isRecord(permissions)) {
    failures.push(`${label}: must declare explicit read-only permissions (contents: read).`);
    return;
  }

  const entries = Object.entries(permissions);
  if (entries.length === 0) {
    failures.push(`${label}: permissions mapping must not be empty.`);
    return;
  }

  for (const [scope, level] of entries) {
    if (level !== "read" && level !== "none") {
      failures.push(
        `${label}: permission '${scope}' must be 'read' or 'none' (found '${String(level)}').`,
      );
    }
  }

  if (requireContentsRead && permissions["contents"] !== "read") {
    failures.push(`${label}: top-level permissions must set 'contents: read'.`);
  }
}

function checkCommonWorkflowSafety(
  fileName: string,
  rawText: string,
  doc: WorkflowDoc,
  failures: string[],
): Set<string> {
  const sharedRustCacheKeys = new Set<string>();

  if (/\bsecrets\./.test(rawText)) {
    failures.push(`${fileName}: must not reference repository secrets.`);
  }

  checkReadOnlyPermissions(doc.permissions, `${fileName} (top-level)`, true, failures);

  const triggers = isRecord(doc.on) ? doc.on : {};
  if ("pull_request_target" in triggers || "workflow_run" in triggers) {
    failures.push(`${fileName}: must not trigger on pull_request_target or workflow_run.`);
  }

  if (!isRecord(doc.jobs) || Object.keys(doc.jobs).length === 0) {
    failures.push(`${fileName}: must declare at least one job.`);
    return sharedRustCacheKeys;
  }

  for (const [jobId, rawJob] of Object.entries(doc.jobs)) {
    if (!isRecord(rawJob)) {
      failures.push(`${fileName} job '${jobId}': invalid job definition.`);
      continue;
    }
    const job = rawJob as WorkflowJob;

    if (job.permissions !== undefined) {
      checkReadOnlyPermissions(job.permissions, `${fileName} job '${jobId}'`, false, failures);
    }

    if (job.environment !== undefined) {
      failures.push(
        `${fileName} job '${jobId}': must not reference deployment environment access.`,
      );
    }

    if (typeof job["timeout-minutes"] !== "number" || job["timeout-minutes"] <= 0) {
      failures.push(`${fileName} job '${jobId}': must set a positive timeout-minutes.`);
    }

    if (!Array.isArray(job.steps) || job.steps.length === 0) {
      failures.push(`${fileName} job '${jobId}': must declare steps.`);
      continue;
    }

    for (const [idx, rawStep] of job.steps.entries()) {
      if (!isRecord(rawStep)) {
        failures.push(`${fileName} job '${jobId}' step ${String(idx + 1)}: invalid step.`);
        continue;
      }
      const step = rawStep as WorkflowStep;
      const stepLabel = `${fileName} job '${jobId}' step '${step.name ?? String(idx + 1)}'`;

      if (typeof step.uses === "string") {
        if (!step.uses.startsWith("./") && !SHA_PIN_PATTERN.test(step.uses)) {
          failures.push(
            `${stepLabel}: third-party action '${step.uses}' must be pinned to a full 40-char commit SHA.`,
          );
        }

        if (step.uses.startsWith("actions/checkout@")) {
          if (!isRecord(step.with) || !isFalseLike(step.with["persist-credentials"])) {
            failures.push(`${stepLabel}: actions/checkout must set 'persist-credentials: false'.`);
          }
        }

        if (step.uses.startsWith("Swatinem/rust-cache@")) {
          if (!isRecord(step.with)) {
            failures.push(`${stepLabel}: Swatinem/rust-cache must configure explicit inputs.`);
          } else {
            if (!isFalseLike(step.with["cache-targets"])) {
              failures.push(
                `${stepLabel}: Swatinem/rust-cache must set 'cache-targets: "false"' (no target trees cached).`,
              );
            }
            if (!isFalseLike(step.with["cache-bin"])) {
              failures.push(`${stepLabel}: Swatinem/rust-cache must set 'cache-bin: "false"'.`);
            }
            const sharedKey = step.with["shared-key"];
            if (typeof sharedKey !== "string" || sharedKey.trim() === "") {
              failures.push(
                `${stepLabel}: Swatinem/rust-cache must declare a non-empty 'shared-key'.`,
              );
            } else {
              sharedRustCacheKeys.add(sharedKey);
            }
          }
        }

        if (step.uses.startsWith("jdx/mise-action@")) {
          if (!isRecord(step.with) || !isFalseLike(step.with["persist_github_token"])) {
            failures.push(`${stepLabel}: jdx/mise-action must set 'persist_github_token: false'.`);
          }
        }
      }

      if (typeof step.run === "string") {
        for (const pattern of UNTRUSTED_EXPR_PATTERNS) {
          if (pattern.test(step.run)) {
            failures.push(
              `${stepLabel}: unsafe interpolation of untrusted GitHub event field in run script.`,
            );
          }
        }
      }
    }
  }

  return sharedRustCacheKeys;
}

function checkPrWorkflow(fileName: string, doc: WorkflowDoc, failures: string[]): void {
  if (!isRecord(doc.on)) {
    failures.push(`${fileName}: must declare an 'on' trigger mapping.`);
    return;
  }

  if ("push" in doc.on) {
    failures.push(
      `${fileName}: PR workflow must not trigger on 'push' (skip ordinary branch pushes).`,
    );
  }

  const prTrigger = doc.on["pull_request"];
  if (!isRecord(prTrigger)) {
    failures.push(`${fileName}: must declare 'on.pull_request' with explicit types.`);
  } else {
    const types = new Set(asStringArray(prTrigger["types"]));
    for (const requiredType of ["opened", "reopened", "ready_for_review", "synchronize"]) {
      if (!types.has(requiredType)) {
        failures.push(`${fileName}: on.pull_request.types must include '${requiredType}'.`);
      }
    }
  }

  if (!isRecord(doc.concurrency)) {
    failures.push(`${fileName}: must configure 'concurrency' to cancel superseded PR runs.`);
  } else {
    const group = doc.concurrency["group"];
    if (typeof group !== "string" || !group.includes("github.event.pull_request.number")) {
      failures.push(
        `${fileName}: concurrency.group must scope to github.event.pull_request.number.`,
      );
    }
    if (!isTrueLike(doc.concurrency["cancel-in-progress"])) {
      failures.push(`${fileName}: concurrency.cancel-in-progress must be true.`);
    }
  }

  if (!isRecord(doc.jobs)) {
    return;
  }

  let foundLinuxVerify = false;
  let foundMacosDesktop = false;

  for (const [jobId, rawJob] of Object.entries(doc.jobs)) {
    if (!isRecord(rawJob)) {
      continue;
    }
    const job = rawJob as WorkflowJob;

    if (typeof job.if !== "string" || !job.if.includes("!github.event.pull_request.draft")) {
      failures.push(
        `${fileName} job '${jobId}': must guard with '!github.event.pull_request.draft' so draft PRs consume no runner time.`,
      );
    }

    const steps = Array.isArray(job.steps)
      ? job.steps.filter((s): s is WorkflowStep => isRecord(s))
      : [];

    for (const step of steps) {
      if (typeof step.uses === "string" && step.uses.startsWith("Swatinem/rust-cache@")) {
        if (!isRecord(step.with) || !isFalseLike(step.with["save-if"])) {
          failures.push(
            `${fileName} job '${jobId}': PR rust-cache must set 'save-if: "false"' (read-only restore from trusted main cache).`,
          );
        }
      }
      if (typeof step.uses === "string" && step.uses.startsWith("jdx/mise-action@")) {
        if (!isRecord(step.with) || !isFalseLike(step.with["cache_save"])) {
          failures.push(
            `${fileName} job '${jobId}': PR mise-action must set 'cache_save: false' (read-only restore from trusted main cache).`,
          );
        }
      }
    }

    const runCommands = steps
      .map((s) => (typeof s.run === "string" ? s.run : ""))
      .filter((cmd) => cmd.length > 0);

    if (job["runs-on"] === "ubuntu-latest") {
      const verifyIdx = runCommands.findIndex((cmd) => /\bjust verify\b/.test(cmd));
      const browserIdx = runCommands.findIndex((cmd) => /\bjust test-browser\b/.test(cmd));
      if (verifyIdx !== -1) {
        foundLinuxVerify = true;
        if (browserIdx === -1) {
          failures.push(
            `${fileName} job '${jobId}': Linux verification job must also run explicit Vitest Browser Mode ('just test-browser').`,
          );
        } else if (browserIdx <= verifyIdx) {
          failures.push(
            `${fileName} job '${jobId}': 'just verify' must run before Playwright/Vitest Browser Mode setup so portable verification runs on a clean runner.`,
          );
        }
        const combinedRuns = runCommands.join("\n");
        if (/libwebkit2gtk|libgtk-3-dev/.test(combinedRuns)) {
          failures.push(
            `${fileName} job '${jobId}': Linux portable verification job must not install Tauri desktop SDK packages.`,
          );
        }
      }
    }

    if (job["runs-on"] === "macos-latest") {
      const hasDesktopCheck = runCommands.some((cmd) => /\bjust desktop-check\b/.test(cmd));
      if (hasDesktopCheck) {
        foundMacosDesktop = true;
        const needsList = asStringArray(job.needs);
        if (needsList.length === 0) {
          failures.push(
            `${fileName} job '${jobId}': macOS desktop job must depend on a change-detection job so unrelated PRs skip it.`,
          );
        }
        if (
          typeof job.if !== "string" ||
          !job.if.includes("needs.changes.outputs.desktop == 'true'")
        ) {
          failures.push(
            `${fileName} job '${jobId}': macOS desktop job must gate on "needs.changes.outputs.desktop == 'true'".`,
          );
        }
        const hasFrozenBunInstall = runCommands.some((cmd) =>
          /\bbun install --frozen-lockfile\b/.test(cmd),
        );
        if (!hasFrozenBunInstall) {
          failures.push(
            `${fileName} job '${jobId}': macOS desktop job must run 'bun install --frozen-lockfile' before 'just desktop-check'.`,
          );
        }
      }
    }
  }

  if (!foundLinuxVerify) {
    failures.push(
      `${fileName}: missing standard Linux job ('ubuntu-latest') running 'just verify'.`,
    );
  }
  if (!foundMacosDesktop) {
    failures.push(
      `${fileName}: missing standard macOS job ('macos-latest') running 'just desktop-check' when relevant.`,
    );
  }
}

function checkCacheRefreshWorkflow(fileName: string, doc: WorkflowDoc, failures: string[]): void {
  if (!isRecord(doc.on)) {
    failures.push(`${fileName}: must declare an 'on' trigger mapping.`);
    return;
  }

  if ("pull_request" in doc.on) {
    failures.push(`${fileName}: trusted cache-refresh workflow must not trigger on pull_request.`);
  }

  const pushTrigger = doc.on["push"];
  if (!isRecord(pushTrigger)) {
    failures.push(`${fileName}: must trigger on 'push' to main with path filters.`);
  } else {
    const branches = asStringArray(pushTrigger["branches"]);
    if (branches.length !== 1 || branches[0] !== "main") {
      failures.push(`${fileName}: on.push.branches must be strictly ['main'].`);
    }
    const paths = new Set(asStringArray(pushTrigger["paths"]));
    for (const requiredPath of [
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ".cargo/config.toml",
      "mise.toml",
    ]) {
      if (!paths.has(requiredPath)) {
        failures.push(`${fileName}: on.push.paths must include '${requiredPath}'.`);
      }
    }
  }

  if (!isRecord(doc.concurrency) || !isFalseLike(doc.concurrency["cancel-in-progress"])) {
    failures.push(`${fileName}: concurrency.cancel-in-progress should be false for cache refresh.`);
  }

  if (!isRecord(doc.jobs)) {
    return;
  }

  let foundCargoFetch = false;
  for (const [jobId, rawJob] of Object.entries(doc.jobs)) {
    if (!isRecord(rawJob)) {
      continue;
    }
    const job = rawJob as WorkflowJob;
    if (
      typeof job.if !== "string" ||
      !job.if.includes("github.event_name == 'push'") ||
      !job.if.includes("github.ref == 'refs/heads/main'")
    ) {
      failures.push(
        `${fileName} job '${jobId}': must guard with "github.event_name == 'push' && github.ref == 'refs/heads/main'".`,
      );
    }

    const steps = Array.isArray(job.steps)
      ? job.steps.filter((s): s is WorkflowStep => isRecord(s))
      : [];

    for (const step of steps) {
      if (typeof step.uses === "string" && step.uses.startsWith("Swatinem/rust-cache@")) {
        if (!isRecord(step.with) || !isTrueLike(step.with["save-if"])) {
          failures.push(
            `${fileName} job '${jobId}': trusted main cache refresh must set 'save-if: "true"' on rust-cache.`,
          );
        }
      }
      if (typeof step.run === "string") {
        if (/\bcargo fetch --locked\b/.test(step.run)) {
          foundCargoFetch = true;
        }
        if (/\bjust verify\b|\bjust desktop-check\b/.test(step.run)) {
          failures.push(
            `${fileName} job '${jobId}': main cache refresh must not repeat full CI verification on merge.`,
          );
        }
      }
    }
  }

  if (!foundCargoFetch) {
    failures.push(`${fileName}: must run 'cargo fetch --locked' to warm Cargo dependency cache.`);
  }
}

function parseWorkflowsDirArg(argv: string[]): string {
  const flagIndex = argv.indexOf("--workflows-dir");
  if (flagIndex !== -1) {
    const dirArg = argv[flagIndex + 1];
    if (!dirArg) {
      throw new Error("Missing directory path after --workflows-dir.");
    }
    return path.resolve(repoRoot, dirArg);
  }
  return path.join(repoRoot, ".github/workflows");
}

function main(): void {
  const workflowsDir = parseWorkflowsDirArg(process.argv.slice(2));
  const failures: string[] = [];

  checkDesktopRelevanceContract(failures);

  if (!fs.existsSync(workflowsDir)) {
    failures.push(
      `Missing GitHub Actions workflows directory: ${path.relative(repoRoot, workflowsDir)}`,
    );
  } else {
    const entries = fs
      .readdirSync(workflowsDir)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .sort();

    if (!entries.includes("ci.yml")) {
      failures.push("Missing required workflow: .github/workflows/ci.yml");
    }
    if (!entries.includes("cache-refresh.yml")) {
      failures.push("Missing required workflow: .github/workflows/cache-refresh.yml");
    }

    const keysByWorkflow = new Map<string, Set<string>>();

    for (const fileName of entries) {
      const fullPath = path.join(workflowsDir, fileName);
      const rawText = fs.readFileSync(fullPath, "utf8");
      let doc: WorkflowDoc;
      try {
        doc = parseYaml(rawText, fileName) as WorkflowDoc;
      } catch (err) {
        failures.push(`${fileName}: YAML parse failed: ${String(err)}`);
        continue;
      }

      const keys = checkCommonWorkflowSafety(fileName, rawText, doc, failures);
      keysByWorkflow.set(fileName, keys);

      if (fileName === "ci.yml") {
        checkPrWorkflow(fileName, doc, failures);
      } else if (fileName === "cache-refresh.yml") {
        checkCacheRefreshWorkflow(fileName, doc, failures);
      }
    }

    const ciKeys = keysByWorkflow.get("ci.yml");
    const refreshKeys = keysByWorkflow.get("cache-refresh.yml");
    if (ciKeys && refreshKeys && ciKeys.size > 0 && refreshKeys.size > 0) {
      for (const key of ciKeys) {
        if (!refreshKeys.has(key)) {
          failures.push(
            `ci.yml rust-cache shared-key '${key}' does not match cache-refresh.yml (${[...refreshKeys].join(", ")}).`,
          );
        }
      }
    }
  }

  if (failures.length > 0) {
    console.error("GitHub Actions workflow policy check failed:");
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    "Verified GitHub Actions workflows (YAML, read-only permissions, SHA-pinned actions, draft skipping, cancellation, trusted dependency-only caching, and desktop relevance).",
  );
}

main();
