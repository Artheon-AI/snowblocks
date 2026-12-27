// Runs the built programs against an instance that reports other levels, as one does that is older
// or newer. A command that the server lacks is in apps/cli/tests/levels.rs, because none of today
// needs a newer server.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { API_LEVEL as level } from "@snowblocks/api-client";

import { ours, released, shell, type Problem } from "./shell.mts";
import {
  currentActor,
  inLanes,
  post,
  sessionCookie,
  stand,
  workspacePassword,
} from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** What it says of its levels. Nothing at all is what a server from before them says. */
type Levels = { api_level?: number; oldest_client_level?: number };
type Seen = { path: string; proof: boolean };

const today: Levels = { api_level: level, oldest_client_level: 1 };
/** A server that takes no client of today any more. */
const demanding: Levels = { api_level: 9, oldest_client_level: level + 1 };
const client = "client_too_old";
const server = "server_too_old";

/** Stands in front of the instance and changes only what it says of its levels. */
async function reporting(instance: string, first: Levels) {
  let levels = first;
  /** Which instance takes over the address, once somebody has sent a session. */
  let heir: string | undefined;
  let isGone = false;
  const seen: Seen[] = [];
  const place = await stand(async (request, response) => {
    const { cookie, authorization } = request.headers;
    seen.push({ path: request.url!, proof: !!(cookie ?? authorization) });
    const body = Buffer.concat(await request.toArray());
    if (heir && !isGone && (cookie ?? authorization)) {
      isGone = true;
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "updating" }));
      return;
    }
    const real = await fetch(instance + request.url!, {
      method: request.method!,
      headers: {
        "content-type": "application/json",
        ...(cookie && { cookie }),
        ...(authorization && { authorization }),
      },
      ...(request.method !== "GET" && { body }),
    });
    let text = await real.text();
    if (request.url === "/api/health") {
      const { status } = JSON.parse(text) as { status: string };
      text = JSON.stringify({ status, ...levels });
    }
    if (isGone && request.url === "/api/readiness")
      text = JSON.stringify({ ...JSON.parse(text), instance_id: heir });
    if (response.destroyed) return;
    const session = real.headers.get("set-cookie");
    response.writeHead(real.status, {
      "content-type": "application/json",
      ...(session && { "set-cookie": session }),
    });
    response.end(text);
  });
  return {
    ...place,
    seen,
    /** From now on it is another version. */
    update(next: Levels) {
      levels = next;
      seen.length = 0;
    },
    /** It answers once that it is updated, and another instance comes back. */
    replace(instance_id: string) {
      heir = instance_id;
      seen.length = 0;
    },
  };
}

export async function checkLevels(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "levels-code");
  const { run, inTerminal } = shell(database, running.url);
  const cookie = sessionCookie(
    await post(running.url, "sign-in", {
      ...{ instance_id, username: "alex", password: workspacePassword },
    }),
  );
  const actor = await currentActor(running.url, cookie);
  /** What Allow does on the page of the link. */
  const answer = (request: string) =>
    post(running.url, "terminal-sign-in/answer", { actor, request, allow: true }, cookie);
  const link = /\/connect\/([0-9a-f]{32})/;

  const main = await reporting(running.url, today);
  const { url } = main;
  /** Signs in with the program that people install, and allows it while that waits. */
  const login = async (at: string, allowed: () => Promise<unknown>) => {
    const asked = await run(["login", at], { program: released });
    const request = link.exec(asked.output)?.[1] ?? assert.fail(asked.output);
    const waited = run(["login", "--wait", at], { program: released });
    await delay(1000);
    if (await allowed()) await expect(await answer(request), 204);
    return waited;
  };
  const nobodyAsks = () => assert.deepEqual(main.seen, [{ path: "/api/health", proof: false }]);

  // Of the same version, newer or a little older: they work, and nobody reads a word about it.
  for (const signed of [
    await login(url, () => Promise.resolve(true)),
    await run(["api", "signIn", "--username", "alex", "--password", "-"], {
      ...{ url, input: workspacePassword + "\n" },
    }),
  ])
    assert.equal(signed.code, 0, signed.output);
  for (const levels of [today, { api_level: 9, oldest_client_level: 1 }]) {
    main.update(levels);
    for (const [program, who] of [
      [released, []],
      [ours, ["--as", "alex"]],
    ] as const) {
      const { code, output, notes } = await run(["block", "list", "-w", "North", ...who], {
        ...{ url, program },
      });
      assert.deepEqual([code, notes], [0, ""], output);
      assert(!/level|update|too old/i.test(output), output);
    }
    assert(
      main.seen.some(({ proof }) => proof),
      "This stand-in cannot tell who sends a session",
    );
  }

  // Outside the range, whatever someone runs asks for the levels and nothing else.
  const commands: [string, string[], string?][] = [
    [released, ["block", "list", "-w", "North"]],
    [released, ["api", "listWorkspaces"]],
    [released, ["member", "remove", "cam", "-w", "North", "--confirm", "cam"]],
    [ours, ["block", "remove", "Sales", "-w", "North", "--as", "alex"]],
    [ours, ["api", "signIn", "--username", "bea", "--password", "-"], workspacePassword + "\n"],
    [released, ["login", url]],
  ];
  for (const [levels, error, who] of [
    [demanding, client, /on this machine/],
    [{ api_level: 0, oldest_client_level: 0 }, server, /administrator/],
    [{}, server, /administrator/],
  ] as const)
    for (const [program, args, input] of commands) {
      main.update(levels);
      const { code, output } = await run(args, { url, program, ...(input && { input }) });
      const problem = JSON.parse(output) as Problem;
      assert.deepEqual([code, problem.outcome, problem.error], [2, "not_run", error], output);
      assert.match(problem.next, who);
      nobodyAsks();
    }

  // Whoever signs out is told that the instance never heard of it.
  main.update({});
  const out = await run(["logout", url], { program: released });
  const open = JSON.parse(out.output) as Problem;
  assert.deepEqual([out.code, open.error], [2, "session_may_be_open"], out.output);
  assert.match(open.message, /too old/);
  nobodyAsks();

  // A person reads the same in words.
  main.update(demanding);
  const read = await inTerminal(["block", "list", "--as", "alex"], { url });
  assert.equal(read.code, 2, read.text);
  assert.match(read.text, /✗ This program is too old for Snowblocks at http:/);
  main.update({});
  const old = await inTerminal(["block", "list", "--as", "alex"], { url });
  assert.match(old.text, /✗ Snowblocks at http:\S+ is too old for this program/);
  await main.close();

  // Before the lanes, because only one login after the other collects its session.
  const taken = await reporting(running.url, today);
  const asked = await login(taken.url, () => Promise.resolve(true));
  assert.equal(asked.code, 0, asked.output);

  // The server is updated while a program waits for it.
  await inLanes(
    {
      async "a watch"() {
        const place = await reporting(running.url, today);
        const at = { url: place.url };
        const signedIn = await run(["api", "signIn", "--username", "cam", "--password", "-"], {
          ...{ ...at, input: workspacePassword + "\n" },
        });
        assert.equal(signedIn.code, 0, signedIn.output);
        const args = ["block", "watch", "-w", "North", "--as", "cam", "--seconds", "38"];
        let updated = false;
        const watched = await run(args, {
          ...at,
          onNote(notes) {
            if (updated || !notes.includes("Watching North")) return;
            updated = true;
            // It waits for a change by then. A server that stops ends that.
            setTimeout(() => {
              place.update(demanding);
              place.cut();
            }, 500);
          },
        });
        assert.equal(watched.code, 2, watched.output);
        assert.equal((JSON.parse(watched.output) as Problem).error, client);
        assert.deepEqual(place.seen, [{ path: "/api/health", proof: false }]);
        await place.close();
      },
      async "a sign-in"() {
        const place = await reporting(running.url, today);
        const { code, output } = await login(place.url, () => {
          place.update({});
          return Promise.resolve(true);
        });
        assert.equal(code, 2, output);
        assert.equal((JSON.parse(output) as Problem).error, server);
        assert.deepEqual(place.seen, [{ path: "/api/health", proof: false }]);
        await place.close();
      },
      async "another instance after an update"() {
        taken.replace(crypto.randomUUID());
        const { code, output } = await run(["block", "list", "-w", "North"], {
          ...{ url: taken.url, program: released },
        });
        assert.equal(taken.seen.filter(({ proof }) => proof).length, 1, output);
        assert.deepEqual(
          [code, (JSON.parse(output) as Problem).error],
          [2, "other_instance"],
          output,
        );
        await taken.close();
      },
      async "something else at the address"() {
        const seen: string[] = [];
        const other = await stand((request, response) => {
          // First like a proxy whose server is away. A command waits for that, and still sends
          // nothing before it knows who answers.
          response.writeHead(seen.push(request.url!) < 3 ? 502 : 404).end("<!doctype html>");
        });
        const { code, output } = await run(["api", "listWorkspaces", "--as", "alex"], {
          url: other.url,
        });
        assert.equal(code, 2, output);
        assert.equal((JSON.parse(output) as Problem).error, "not_ready");
        assert.deepEqual(seen, Array(3).fill("/api/health"));
        await other.close();
      },
    },
    (check) => check(),
    4,
  );
  await running.stop();
}
