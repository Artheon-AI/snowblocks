import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { connect } from "./internet.ts";
import { done, line, type Place } from "./on-machine.ts";
import { createsTheAccount, works } from "./setup.ts";
import {
  everything,
  isOver,
  isWhole,
  lets,
  type Reason,
  update,
  type Used,
  uses,
  versions,
} from "./updating.ts";
import { password, signIn, until, visit, wayTo } from "./visit.ts";

// An administrator updates a server from the app, as a browser does it: over the internet, with
// the session that they have. What the screens show is in `apps/web/test/being-updated.mts`.

type State = {
  running: string;
  updated_by: string;
  newest: { version: string; notes: string[]; page: string } | null;
  updating: boolean;
  last: { ended: string; problem: Reason | null } | null;
  notice: string | null;
};

const asks = ({ place, workspace }: Used, what: string, cookie: string, more = {}) =>
  visit(place.machine, `/api/version${what}`, {
    ...{ cookie, body: { actor: workspace.actor, ...more } },
  });
async function does(used: Used, what: string, more = {}) {
  const answer = await asks(used, what, used.cookie, more);
  assert.equal(answer.status, 204, answer.text);
}
async function says(used: Used, what = "") {
  const answer = await asks(used, what, used.cookie);
  assert.equal(answer.status, 200, answer.text);
  return answer.json() as unknown as State;
}

/** What a browser gets that opens the address now and then, until the update is over. */
async function opens(used: Used) {
  const { machine } = used.place;
  const { origin, through, options = "", run, work } = wayTo(machine);
  const { status, output } = await run(`cd ${work}; rm -f pages; end=$(($(date +%s) + 60))
    until [ -e over ] || [ $(date +%s) -gt $end ]; do
      ${through} curl -s --max-time 5 ${options} -H 'accept: text/html,*/*' \\
        -w '\\nstatus %{http_code}\\n' ${origin}/ >>pages
      sleep 0.1
    done; grep '^status\\|<title>\\|<h1\\|id="root"\\|refresh' pages; rm -f pages over`);
  assert.equal(status, 0, output);
  return output;
}

/** One that does not work: the old version is back, and the administrator hears why. */
async function hearsWhy(used: Used) {
  const { began } = await waitsFor(used, () => does(used, "/update"));
  const { running, last, notice, updating, newest } = await says(used);
  assert.deepEqual([running, updating, newest?.version], [versions.old, false, versions.new]);
  assert.deepEqual([last?.ended, last?.problem?.error], ["returned", "needs_attention"]);
  assert.match(last!.problem!.message, /database/);
  assert.equal(notice, `failed ${String(began)}`);
  await does(used, "/dismiss", { notice });
  assert.equal((await says(used)).notice, null);
}

/** Do this, and wait until the update that it starts is over. */
async function waitsFor(used: Used, starts: () => Promise<unknown>) {
  const journal = `${used.settings}/update.json`;
  const before = (await used.rule(`cat ${journal}`)).match(/"began": ?\d+/)![0];
  await starts();
  await used.rule(until(`{ ! grep -q '${before}' ${journal} && ${isOver(used)}; }`));
  return JSON.parse(await used.rule(`cat ${journal}`)) as { began: number; stage: string };
}

async function nobodyElseCan(used: Used) {
  const { machine } = used.place;
  const tom = await signIn(machine, {
    ...used.account,
    username: "tom",
    password: `${password} tom`,
  });
  const me = (await visit(machine, "/api/readiness", { cookie: tom.cookie })).json();
  const actor = { ...used.workspace.actor, account_id: me["account_id"] };
  for (const what of ["", "/check", "/update"]) {
    const no = await asks(used, what, tom.cookie, { actor });
    assert.deepEqual([no.status, no.json()["error"]], [403, "forbidden"], no.text);
  }
  assert.equal(await used.rule(`ls -A ${used.data}/requests`), "", "Somebody asked for it");
}

export async function updatesInTheApp(place: Place) {
  const { machine, from } = place;
  await connect(machine, { knows: true });
  for (const user of ["script", "person", "owner"] as const)
    await done(machine, line(from, "good"), user);
  const { link } = await works(place, "--connect direct --yes");
  const used = await uses(place, await createsTheAccount(machine, link!));
  const { running, updated_by, newest } = await says(used, "/check");
  assert.deepEqual([running, updated_by, newest], [versions.old, "service", null]);

  // A new version comes out. The first try from a terminal says where, and does not work.
  await lets(used, { fails: "yes" });
  await update(used, "update", 1);
  const before = await everything(used);
  assert.equal((await says(used, "/check")).newest?.version, versions.new);
  await nobodyElseCan(used);
  await hearsWhy(used);
  await isWhole(used, versions.old, 0);
  assert.deepEqual(await everything(used), before);

  await lets(used, { fails: "no", seconds: 10 });
  const pages = opens(used);
  pages.catch(() => {});
  await waitsFor(used, async () => {
    await does(used, "/update");
    // It can take a moment until the door closes, and one more in which nothing answers.
    await used.rule(until(`grep -q '"stage": "starting"' ${used.settings}/update.json`));
    // The proxy can still answer 502 while PostgreSQL and the server start.
    // Check the first response from Snowblocks during the ten-second update.
    let answer = await asks(used, "", used.cookie);
    const end = performance.now() + 8_000;
    while (answer.status === 502 && performance.now() < end) {
      await delay(200);
      answer = await asks(used, "", used.cookie);
    }
    const { status, text } = answer;
    assert.deepEqual([status, /"error":"updating"/.test(text)], [503, true], text);
  });
  const { run, work } = wayTo(machine);
  await run(`touch ${work}/over`);
  const seen = await pages;
  // Not an empty page or an error of somebody else. The web server is replaced as well, so there can
  // be a moment in which nobody answers at all, which is 000.
  const kinds = new Set(seen.match(/^status .+/gm));
  kinds.delete("status 000");
  assert.deepEqual([...kinds].toSorted(), ["status 200", "status 502"]);
  assert.equal(
    seen.match(/doesn’t answer/g)?.length,
    seen.match(/^status 502/gm)?.length,
    "An empty page",
  );

  // With the session from before, and without a word about it.
  const now = await says(used);
  assert.deepEqual([now.running, now.last?.ended, now.newest], [versions.new, "updated", null]);
  assert.deepEqual([now.updating, now.notice], [false, null]);
  await isWhole(used, versions.new, 1);
  assert.deepEqual(await everything(used), before);
}
