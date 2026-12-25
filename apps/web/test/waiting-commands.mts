// The command line while the database of the server is away, and at one that no waiting makes usable.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { hold } from "./blocks.mts";
import { released, shell, type Problem } from "./shell.mts";
import { currentActor, launch, post, sessionCookie, workspacePassword } from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** PostgreSQL ends in the middle of a commit, stays away and comes back, with the CLI at work. */
export async function checkCommandsWithoutDatabase(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "away-code");
  const { url } = running;
  const { run: start, inTerminal } = shell(database, url);
  const run = (args: string[], onNote?: (notes: string) => void) =>
    start(args, { program: released, ...(onNote && { onNote }) });
  async function done<Answer>(args: string[]) {
    const { code, output } = await run(args);
    assert.equal(code, 0, output);
    return JSON.parse(output) as Answer;
  }
  async function fails(args: string[]) {
    const { code, output } = await run(args);
    assert.equal(code, 2, output);
    return JSON.parse(output) as Problem;
  }
  const cookie = sessionCookie(
    await post(url, "sign-in", { instance_id, username: "alex", password: workspacePassword }),
  );
  const { link, next_command } = await done<{ link: string; next_command: string }>(["login", url]);
  const answer = { actor: await currentActor(url, cookie), request: link.slice(-32), allow: true };
  await expect(await post(url, "terminal-sign-in/answer", answer, cookie), 204);
  await done(next_command.split(" ").slice(1));
  const add = (name: string) => ["block", "add", name, "https://away.example", "-w", "North"];
  const names = async () =>
    (await done<{ blocks: { name: string }[] }>(["block", "list", "-w", "North"])).blocks.map(
      (block) => block.name,
    );
  await done(add("Before"));

  // Someone watches the whole time.
  const watching = Promise.withResolvers<void>();
  const watched = run(
    ["block", "watch", "-w", "North", "--changes", "2", "--seconds", "35"],
    (notes) => notes.includes("Watching") && watching.resolve(),
  );
  await watching.promise;

  database.sql(hold("NEW.block->>'name' = 'Interrupted'"));
  const interrupted = fails(add("Interrupted"));
  while (!database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep'"))
    await delay(20);
  database.stop("immediate");
  const unknown = await interrupted;
  assert.partialDeepStrictEqual(unknown, { outcome: "unknown", error: "no_answer" });

  // Each command says that Snowblocks waits, and that nothing was done.
  for (const args of [["status"], add("Lost")]) {
    const problem = await fails(args);
    assert.partialDeepStrictEqual(problem, { outcome: "not_run", error: "starting" });
    assert.match(problem.message, /waits for its database[^]*nothing was/);
    assert.match(problem.next, /goes on by itself/);
  }
  assert.match(
    (await inTerminal(["status"], { program: released })).text,
    /waits for its database/,
  );

  // Then everything goes on, and only what was confirmed is there.
  database.start();
  assert.deepEqual(await names(), ["Before"]);
  for (let i = 0; i < 2; i++) {
    const repeat = unknown.repeat!.replace("snowblocks", `'${released}'`);
    const { code, output } = await start(["-c", repeat], { input: "", program: "sh" });
    assert.equal(code, 0, output);
    assert.deepEqual(await names(), ["Before", "Interrupted"]);
  }
  await done(add("After"));
  const { output } = await watched;
  const seen = output.trim().split("\n");
  assert.deepEqual(
    seen.map((line) => (JSON.parse(line) as { block?: { name: string } }).block?.name),
    ["Interrupted", "After", undefined],
  );
  // The log says it once each time, for whoever looks after the server.
  for (const line of [/database went away/g, /database is back/g])
    assert.equal(running.logs().match(line)?.length, 1, running.logs());
  await running.stop();

  // No waiting helps with a database that a newer version has used.
  database.sql(`INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
    VALUES (1000, 'newer', true, 'newer', 0)`);
  const refused = await launch(database, running.port);
  assert.match(refused.logs(), /A newer version.*Start that version/);
  const problem = await fails(["status"]);
  assert.partialDeepStrictEqual(problem, { outcome: "not_run", error: "needs_attention" });
  assert.match(problem.next, /log of the server/);
  await refused.stop();
}
