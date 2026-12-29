// Stands in for the service that updates an instance, and for the place with the releases. The real
// ones are tried with real packages, see `scripts/release/update.ts`. Here both versions are the
// same program, so only what people see and what they save is checked.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { launch, stand, type Hosting } from "./support.mts";
import { signForTests } from "../../../scripts/release/sign.ts";
import type { Postgres } from "../../../scripts/postgres.ts";
import { versionAfter, versionIn } from "../../../scripts/release/version.ts";

/** What runs here, and what it is updated to. */
export const versions = { old: versionIn(), new: versionAfter(versionIn()) };

/** Lists `version` as the newest one, signed as ours. Counts who asks. */
export async function startReleases(version: string, notes: string[]) {
  const release = { version, commit: "0".repeat(40), date: "2026-12-25", notes, files: [] };
  const list = JSON.stringify({ format: 1, versions: [release] });
  const signature = signForTests(Buffer.from(list), "for tests");
  let asked = 0;
  const server = await stand((request, response) => {
    if (request.url === "/latest/download/versions.json") asked++;
    response.end(request.url!.endsWith(".minisig") ? signature : list);
  });
  return { ...server, asked: () => asked };
}

type Reason = { error: string; message: string; next: string };

/** Where an instance and its service meet, in the folder of its database. */
export function updates(database: Postgres, releases: string, to: string) {
  const folder = path.join(database.socket, "updates");
  const [requests, file] = [path.join(folder, "requests"), path.join(folder, "update.json")];
  mkdirSync(requests, { recursive: true });
  const request = path.join(requests, "update");
  const began = { from: versions.old, to, began: 0 };
  /** All at once, as the service does it. The server reads it at any moment. */
  function say(stage: string, closed: boolean, problem: Reason | null = null) {
    writeFileSync(file + ".new", JSON.stringify({ format: 1, stage, closed, ...began, problem }));
    renameSync(file + ".new", file);
  }
  const hosting: Hosting = {
    SNOWBLOCKS_UPDATE: file,
    SNOWBLOCKS_ASK_FOR_UPDATE: requests,
    SNOWBLOCKS_RELEASES: releases,
  };
  return {
    hosting,
    asked: () => existsSync(request),
    /**
     * Do what the service does, in its order: close, stop, copy, start behind the closed door, open.
     * `meanwhile` runs while nothing answers, and `behind` while the new version keeps people out.
     */
    async update(
      running: Awaited<ReturnType<typeof launch>>,
      {
        webPort,
        problem,
        meanwhile,
        behind,
      }: {
        webPort?: number;
        problem?: Reason;
        meanwhile?: () => Promise<unknown>;
        behind?: () => Promise<unknown>;
      } = {},
    ) {
      // Commands tell two updates apart by this second. The real service rests between them.
      began.began = Math.max(Math.floor(Date.now() / 1000), began.began + 1);
      say("stopping", true);
      await running.stop();
      await meanwhile?.();
      say("starting", true);
      const next = await launch(database, running.port, undefined, webPort, hosting);
      await behind?.();
      say(problem ? "returned" : "updated", false, problem);
      rmSync(request, { force: true });
      return next;
    },
    /** The service looks at its folder all the time. */
    async noticed() {
      for (let i = 0; i < 400 && !existsSync(request); i++) await delay(25);
      assert(existsSync(request), "Nobody asked for an update");
    },
  };
}
