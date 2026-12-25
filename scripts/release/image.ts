import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, utimesSync } from "node:fs";
import path from "node:path";

import { filesIn } from "./archive.ts";
import { output } from "./finish.ts";
import type { SystemName } from "./pins.ts";

// The image for Docker Compose, one for each processor. Like the packages it is only a file here,
// and whoever publishes it loads that file. Docker keeps nothing of it under a name.

export const images = path.join(path.dirname(output), "images");
export const imageFile = (version: string, system: SystemName) =>
  `snowblocks-image-${version}-${system}.tar`;

type Image = {
  system: SystemName;
  platform: string;
  /** What is in it, as it lies in /opt/snowblocks. */
  folder: string;
  version: string;
  commit: string;
  /** The one time that everything in it has. */
  time: number;
};

export async function buildImage(
  { system, platform, folder, version, commit, time }: Image,
  run: (command: string, args: string[], env?: NodeJS.ProcessEnv) => Promise<void>,
) {
  for (const name of filesIn(folder))
    for (let one = name; one !== "."; one = path.dirname(one))
      utimesSync(path.join(folder, one), time, time);
  utimesSync(folder, time, time);
  const labels = {
    source: "https://github.com/Artheon-AI/snowblocks",
    title: "Snowblocks",
    version,
    revision: commit,
  };
  mkdirSync(images, { recursive: true });
  const file = path.join(images, imageFile(version, system));
  const id = `${file}.id`;
  await run(
    "docker",
    [
      ...["build", "--platform", platform, "--provenance=false", "--iidfile", id],
      ...Object.entries(labels).flatMap(([name, value]) => [
        "--label",
        `org.opencontainers.image.${name}=${value}`,
      ]),
      ...["--file", "scripts/release/image.Dockerfile", folder],
    ],
    { SOURCE_DATE_EPOCH: String(time) },
  );
  const made = readFileSync(id, "utf8").trim();
  rmSync(id);
  try {
    await run("docker", ["save", "--output", `${file}.part`, made]);
    renameSync(`${file}.part`, file);
  } finally {
    // Without a name nobody would ever find it again.
    execFileSync("docker", ["image", "rm", made], { stdio: "ignore" });
  }
}
