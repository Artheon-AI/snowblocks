import { spawnSync } from "node:child_process";

import { versionAfter, versionIn } from "./release/version.ts";

// A check that expects our version as text passes until the next release and breaks it then. The
// journeys and scripts take it from where it is defined. This finds the text while somebody writes it.

const version = versionIn();
const either = [version, versionAfter(version)].join("|").replaceAll(".", String.raw`\\?\.`);
const { status, stdout, stderr } = spawnSync(
  "git",
  [
    ...["grep", "--untracked", "-nE", `(^|[^0-9.])(${either})($|[^0-9.]|\\.[^0-9])`, "--"],
    // The last one gives its own copy of the source the numbers that it expects.
    ...["apps/web/test/*.mts", "scripts/*.ts", ":!scripts/release/test-publish.ts"],
  ],
  { encoding: "utf8" },
);
// 1 says that nothing was found.
if (status === 0) {
  console.error(
    `These lines name our version or the next one, so a release would break them. Use versionIn() and versionAfter() of scripts/release/version.ts, or 99.0.0 for one that is made up:\n${stdout}`,
  );
  process.exit(1);
}
if (status !== 1) throw new Error(stderr);
console.log("No journey and no script expects our version as text.");
