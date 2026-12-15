import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { tools } = Bun.TOML.parse(readFileSync("mise.toml", "utf8")) as {
  tools: Record<string, string>;
};
const { toolchain } = Bun.TOML.parse(readFileSync("rust-toolchain.toml", "utf8")) as {
  toolchain: { channel: string; components: string[] };
};

function check(command: string, range: string, hint: string) {
  const [bin, ...args] = command.split(" ");
  if (!bin) throw new Error("Missing tool name");
  const result = spawnSync(bin, [...args, "--version"], { encoding: "utf8" });
  const version = result.stdout?.match(/\d+\.\d+\.\d+/)?.[0];
  if (result.status !== 0 || !version || !Bun.semver.satisfies(version, range)) {
    console.error(
      `${command}: found ${version ?? "no working installation"}, requires ${range}. ${hint}`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`  ${command} ${version}`);
}

console.log("Verified prerequisites:");
for (const bin of ["rustc", "cargo"]) {
  check(bin, `~${toolchain.channel}`, "Install rustup and check rust-toolchain.toml.");
}
for (const component of toolchain.components) {
  check(
    `cargo ${component === "rustfmt" ? "fmt" : component}`,
    "*",
    `Run rustup component add ${component}.`,
  );
}
for (const [tool, pin] of Object.entries(tools)) {
  const command = tool
    .split("/")
    .at(-1)
    ?.replace(/^cargo-/, "cargo ");
  if (!command) throw new Error("Invalid tool name in mise.toml");
  check(command, `^${pin}`, "Install the pinned tools in mise.toml.");
}
