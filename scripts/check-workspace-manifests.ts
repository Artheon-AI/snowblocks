import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "..");

type CargoMetadata = {
  workspace_members: string[];
  packages: Array<{
    id: string;
    name: string;
    manifest_path: string;
  }>;
};

function stripTomlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble && ch === "\\") {
      escaped = true;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function manifestInheritsWorkspaceLints(tomlText: string): boolean {
  let currentSection = "";

  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (line === "") {
      continue;
    }

    if (line.startsWith("[")) {
      const tableMatch = /^\[{1,2}\s*([^\]]+?)\s*\]{1,2}$/.exec(line);
      if (tableMatch?.[1]) {
        currentSection = tableMatch[1].trim();
      }
      continue;
    }

    if (currentSection === "lints" && /^workspace\s*=\s*true$/.test(line)) {
      return true;
    }

    if (currentSection === "") {
      if (/^lints\.workspace\s*=\s*true$/.test(line)) {
        return true;
      }
      if (/^lints\s*=\s*\{[^}]*\bworkspace\s*=\s*true\b[^}]*\}$/.test(line)) {
        return true;
      }
    }
  }

  return false;
}

function main(): void {
  const metadataRaw = execFileSync(
    "cargo",
    ["metadata", "--locked", "--no-deps", "--format-version", "1"],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  );
  const metadata = JSON.parse(metadataRaw) as CargoMetadata;
  const memberIds = new Set(metadata.workspace_members);
  const memberPackages = metadata.packages.filter((pkg) => memberIds.has(pkg.id));

  if (memberPackages.length === 0) {
    throw new Error("No Cargo workspace members were found by `cargo metadata --locked`.");
  }

  const missingInheritance: string[] = [];

  for (const pkg of memberPackages) {
    const manifestText = fs.readFileSync(pkg.manifest_path, "utf8");
    if (!manifestInheritsWorkspaceLints(manifestText)) {
      const relPath = path.relative(repoRoot, pkg.manifest_path);
      missingInheritance.push(`${pkg.name} (${relPath})`);
    }
  }

  if (missingInheritance.length > 0) {
    console.error("Cargo workspace lint inheritance check failed.");
    console.error(
      "Every workspace member manifest must declare `[lints] workspace = true` so shared Rust and Clippy policies apply:",
    );
    for (const item of missingInheritance) {
      console.error(`  - ${item}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Verified Cargo lockfile and workspace lint inheritance across ${String(memberPackages.length)} workspace member(s): ${memberPackages.map((pkg) => pkg.name).join(", ")}.`,
  );
}

main();
