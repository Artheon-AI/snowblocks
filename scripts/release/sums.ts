import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { sha256 } from "./download.ts";

// What one job of a release hands to the next, by its content. Every job of a run can replace the
// files that wait between two of them, but nobody else can write what a job says about itself.
//
//   bun scripts/release/sums.ts        list the files that are here
//   bun scripts/release/sums.ts built  only those that belong to one system, and not the list of all
//   bun scripts/release/sums.ts check  compare them with the list in SUMS

/** What `finish.ts` writes, which a build also does for itself. */
const ofAll = /^out\/(versions\.json|install\.sh|compose\.yaml)$/;

/** It comes later than the list that it signs, and proves itself. */
const signature = "out/versions.json.minisig";

/** Every other file. */
export function sums(folder: string) {
  const names = ["out", "made", "images"].flatMap((part) =>
    existsSync(path.join(folder, part))
      ? readdirSync(path.join(folder, part), { recursive: true, encoding: "utf8" })
          .map((name) => `${part}/${name}`)
          .filter((name) => name !== signature)
      : [],
  );
  return names
    .toSorted()
    .map((name) => `${sha256(readFileSync(path.join(folder, name)))}  ${name}`);
}

const nameOf = (line: string) => line.slice(line.indexOf("  ") + 2);

/** What differs from the lists that the jobs before made, one line for each. */
export function changed(folder: string, lists: string) {
  const [is, was] = [sums(folder), lists.split("\n").filter(Boolean)];
  const others = [
    ...was.filter((one) => !is.includes(one)),
    ...is.filter((one) => !was.includes(one)),
  ];
  return [...new Set(others.map(nameOf))].toSorted();
}

if (import.meta.main) {
  const folder = "target/release-files";
  if (process.argv[2] === "check") {
    const others = changed(folder, process.env["SUMS"] ?? "");
    if (others.length) {
      console.error(`These are not the files that the job before made: ${others.join(", ")}`);
      process.exit(1);
    }
  } else {
    const built = process.argv[2] === "built";
    const lines = sums(folder).filter((line) => !built || !ofAll.test(nameOf(line)));
    console.log(lines.join("\n"));
  }
}
