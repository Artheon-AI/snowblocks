import { spawnSync } from "node:child_process";

// Clippy while you build. It fails on everything that just lint-rust refuses, but for unused code,
// which is only a warning here. Flags for the compiler cannot say that: --force-warn also reports
// what #[expect] and macros such as tokio::select! allow. What Cargo says about a Cargo.toml is a
// warning here too.

const unused = new Set(["dead_code", "unused_imports", "unused_mut", "unused_variables"]);

type Line = {
  reason: string;
  message?: { code: { code: string } | null; level: string; rendered: string };
};
const { status, stdout } = spawnSync(
  "cargo",
  ["clippy", "--locked", "--all-targets", "--message-format=json"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 256 * 1024 * 1024 },
);
/** The library and its tests say the same twice. */
const said = new Set<string>();
let refused = status !== 0;
for (const line of stdout.split("\n").filter(Boolean)) {
  const { reason, message } = JSON.parse(line) as Line;
  if (reason !== "compiler-message" || !message || said.has(message.rendered)) continue;
  said.add(message.rendered);
  console.log(message.rendered);
  if (!unused.has(message.code?.code ?? "")) refused = true;
}
process.exitCode = refused ? 1 : 0;
