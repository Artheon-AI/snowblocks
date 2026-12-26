const mac = process.platform === "darwin";
/** These write what the suites read, so they run first and alone. */
export const first = ["verify", ...(mac ? ["desktop-check"] : [])];
/** The most PostgreSQL servers each suite was seen to hold at once. The longest come first. */
export const servers: Record<string, number> = {
  "test-instance-browser": 10,
  "test-instance-webkit": 12,
  ...(mac && { "test-desktop": 6, "test-machine-desktop": 1, "test-app-update": 0 }),
  "test-remote": 2,
  "test-remote-webkit": 2,
  "test-snowblocks": 2,
  "test-launcher": 1,
  "test-release": mac ? 4 : 1,
  "check-queries": 1,
  "test-database": 1,
  "test-browser": 0,
};
/** Only when named. The browser suite includes the first two, the rest is about the checks. */
export const onDemand: Record<string, number> = {
  "test-instance": 11,
  "test-rename": 2,
  "test-runner": 10,
  ...(mac && { "test-runner-desktop": 6 }),
};
/** What test-all does not run, but takes servers too when someone starts it. */
export const others: Record<string, number> = {
  "prepare-queries": 1,
  "one instance journey": 2,
  "desktop-trial": 3,
  "remote-trial": 2,
};
/** What only a Mac runs. */
export const macOnly = [
  "desktop-check",
  "test-desktop",
  "test-machine-desktop",
  "test-app-update",
  "test-runner-desktop",
];
