/** Something to check. It runs `just NAME`, which also repeats it alone. */
export type Suite = {
  /** What has to pass before, because this one uses what it writes. */
  after?: string[];
  /** What has to be over before, if it runs too. */
  behind?: string[];
  /** The most PostgreSQL servers it was seen to hold at once. */
  servers?: number;
  /** After this time it is stopped. */
  minutes?: number;
  /** It passes with unused code, but its output then has this. */
  unused?: RegExp;
};

const packages = ["build-rust", "web-build", "build-desktop-host", "release-files-newer"];
/** What starts first is what others wait for. Journeys are not here, see apps/web/test/instance.mts. */
export const suites: Record<string, Suite> = {
  "check-locked": {},
  "build-rust": { minutes: 30 },
  "web-build": {},
  typecheck: {},
  "lint-web": {},
  "lint-web-early": { unused: /\(no-unused-vars\)/ },
  "test-web": {},
  "check-sql": {},
  "check-rust": {},
  "check-catalog": {},
  "check-ci": {},
  "fmt-rust-check": {},
  "fmt-web-check": {},
  "check-queries": { servers: 1 },
  "deny-rust": {},
  "test-rust-nextest": { after: ["build-rust"] },
  "test-database": { after: ["build-rust"], servers: 1 },
  "lint-rust": { after: ["build-rust"] },
  "lint-rust-early": { after: ["build-rust"], unused: /^warning: / },
  "check-api": { after: ["build-rust"] },
  "test-api-client": { after: ["build-rust"] },
  "test-rust-doc": { after: ["build-rust"] },
  "test-browser": {},
  "test-remote": { after: ["build-rust", "web-build"], servers: 2 },
  "test-remote-webkit": { after: ["build-rust", "web-build"], servers: 2 },

  // It starts servers with Cargo, which would wait for whoever builds longer than the suite does.
  "test-launcher": {
    after: ["build-rust"],
    behind: [
      "desktop-check",
      "build-desktop-host",
      "release-files-newer",
      "lint-rust",
      "test-rust-doc",
    ],
    servers: 1,
  },
  "desktop-check": { after: ["build-rust", "web-build"], minutes: 30 },
  "build-desktop-host": { after: ["build-rust", "web-build"], minutes: 30 },
  "test-desktop": { after: packages.slice(0, 3), servers: 6 },
  "release-files-newer": { after: ["build-rust", "web-build"], minutes: 30 },
  "test-machine-desktop": { after: packages, servers: 1 },
  "test-app-update": { after: ["release-files-newer"] },
  "test-release": {
    after: ["release-files-newer"],
    servers: process.platform === "darwin" ? 4 : 1,
  },
  "test-publish": {},
  "test-updates": { after: ["build-rust"] },
};

/** What `just check` always runs, beside the journeys that begin with sign-in. */
export const always = [
  ...["check-locked", "build-rust", "web-build", "typecheck", "lint-web-early", "test-web"],
  ...["check-sql", "check-rust", "check-catalog", "check-ci", "fmt-rust-check", "fmt-web-check"],
  ...["check-queries", "test-rust-nextest", "test-database", "lint-rust-early", "check-api"],
  "test-api-client",
];
/** What `just test-all` runs beside the journeys. It refuses unused code. */
export const all = [
  ...always.map((name) => name.replace(/-early$/, "")),
  ...["deny-rust", "test-rust-doc", "test-browser", "test-remote"],
  "test-remote-webkit",
];
/**
 * Journeys that test-all leaves out, because they take long and find something only when sync changed.
 * On a machine without much power one takes almost ten minutes by itself, so it has this many.
 */
export const long = ["converge-browser"];
export const longMinutes = 25;

/** Places that need more than `just check` and `just test-all`, and what to run for them. */
export const more: [what: string, where: RegExp, run: string][] = [
  [
    "The desktop app",
    /^apps\/desktop\/|^apps\/web\/test\/(desktop|connections|elsewhere|entering|this-machine|too-old)\.mts|^apps\/web\/src\/features\/connections\//,
    "desktop-check test-desktop",
  ],
  [
    "What the desktop app builds on",
    /^packages\/api-client\/openapi\.json|^crates\/local\/|^catalog\/apps\.json|^Cargo\.lock/,
    "desktop-check",
  ],
  [
    "Setting up from the desktop app",
    /^apps\/web\/src\/features\/machine\/|^apps\/desktop\/src\/machine/,
    "test-machine-desktop",
  ],
  [
    "How data is kept in sync",
    /^apps\/web\/src\/sync\/|^apps\/server\/src\/platform\/(turn|live)|^apps\/web\/test\/(converge[./]|saved\.mts)/,
    "converge-browser",
  ],
  [
    "How a checkout starts",
    /^scripts\/(dev|local|local-settings|ports|postgres|test-postgres)\.ts|^scripts\/operator-socket\.sh/,
    "test-launcher",
  ],
  [
    "How the desktop app updates itself",
    /^apps\/desktop\/src\/update|^scripts\/release\/.*app/,
    "test-app-update",
  ],
  [
    "Setup or releases",
    /^crates\/(setup|release)\/|^scripts\/release\//,
    "test-publish test-release",
  ],
  [
    "How the command line updates itself",
    /^apps\/cli\/src\/update|^crates\/release\/|^scripts\/release\/test-updates/,
    "test-updates",
  ],
];

/** How many servers a suite takes when someone starts it by itself, with those that only a person starts. */
export const servers: Record<string, number> = {
  ...Object.fromEntries(Object.entries(suites).map(([name, suite]) => [name, suite.servers ?? 0])),
  "prepare-queries": 1,
  "desktop-trial": 3,
  "remote-trial": 2,
};
