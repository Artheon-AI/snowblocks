import { readFileSync, statSync } from "node:fs";
import { relative } from "node:path";

for (const lock of ["Cargo.lock", "bun.lock"]) {
  const file = statSync(lock, { throwIfNoEntry: false });
  if (!file?.isFile() || !file.size) {
    console.error(`Missing or empty ${lock}. Restore the committed lockfile before installing.`);
    process.exit(1);
  }
}

// --no-deps skips lockfile validation, including changes to native-only dependencies.
const cargo = Bun.spawn(["cargo", "metadata", "--locked", "--format-version", "1"], {
  stderr: "inherit",
});
const output = await new Response(cargo.stdout).text();
if (await cargo.exited) process.exit(1);
const metadata = JSON.parse(output) as {
  workspace_members: string[];
  packages: { id: string; manifest_path: string }[];
};

const members = new Set(metadata.workspace_members);
for (const pkg of metadata.packages) {
  if (!members.has(pkg.id)) continue;
  const manifest = Bun.TOML.parse(readFileSync(pkg.manifest_path, "utf8")) as {
    lints?: { workspace?: boolean };
  };
  if (manifest.lints?.workspace !== true) {
    console.error(`${relative(".", pkg.manifest_path)} must declare [lints] workspace = true.`);
    process.exitCode = 1;
  }
}
