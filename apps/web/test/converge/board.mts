import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import type { Browser, BrowserContext, Page } from "playwright";

import { visit, type Place } from "../blocks.mts";
import { webOrigin } from "../support.mts";
import { expect, seedTeam, signIn } from "../team.mts";
import { count, network, type Tally } from "./network.mts";
import { random, type Random } from "./random.mts";
import type { Postgres } from "../../../../scripts/postgres.ts";

/** The cards of each column of a board, by the ID of its stage. */
type Columns = Record<string, string[]>;
type Saving = { records: { id: string; edit?: { saw: string; want: string }[] }[] };
type Pipeline = { stages: { stage: string; count: number; ids: string[]; ended?: object }[] };

/** What a page shows. Runs there. */
const shown = () =>
  Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>("section[data-stage]"), (part) => [
      part.dataset["stage"]!,
      Array.from(part.querySelectorAll<HTMLElement>("li[data-id]"), (li) => li.dataset["id"]!),
    ]),
  ) as Columns;
const columnOf = (columns: Columns, id: string) =>
  Object.keys(columns).find((stage) => columns[stage]!.includes(id));

/** Say what is there instead of a card. */
async function missing(page: Page, id: string, cause: unknown): Promise<never> {
  const columns = JSON.stringify(await page.evaluate(shown));
  const text = await page.locator("body").innerText();
  throw new Error(`No card ${id} at ${page.url()}\n${columns}\n${text}`, { cause });
}

/** Move a card with the keys or with the pointer, the way they would, and say where it is then. */
async function moveOne(page: Page, id: string, chance: Random) {
  const card = page.locator(`[id="card-${id}"]`);
  const before = await page.evaluate(shown);
  if (chance.upTo(2)) {
    await card.focus().catch(async (error: unknown) => missing(page, id, error));
    const key = chance.pick(["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]);
    const now = await page.evaluate(shown);
    // From there it goes on into Won, which is no column of these.
    const isLast = columnOf(now, id) === Object.keys(now).at(-1);
    await page.keyboard.press(`Shift+${isLast && key === "ArrowRight" ? "ArrowLeft" : key}`);
  } else {
    const goal = `section[data-stage="${chance.pick(Object.keys(before))}"]`;
    const boxes = await page.evaluate(
      (all) => all.map((one) => document.querySelector(one)?.getBoundingClientRect().toJSON()),
      [`[id="card-${id}"]`, goal],
    );
    const [from, to] = boxes as (DOMRect | undefined)[];
    // The stage can be gone by now.
    if (!from || !to) return columnOf(before, id);
    await page.mouse.move(from.x + 90, from.y + from.height - 8);
    await page.mouse.down();
    await page.mouse.move(from.x + 98, from.y + from.height - 8);
    // News can put another card under the pointer just before the press, and that is not theirs.
    const isIt = await page.evaluate(
      (id) => !!document.querySelector(`[data-held] [id="card-${id}"]`),
      id,
    );
    if (!isIt) await page.keyboard.press("Escape");
    await page.mouse.move(to.x + 90, to.y + 90 + chance.upTo(200), { steps: 4 });
    await page.mouse.up();
  }
  await delay(60);
  return columnOf(await page.evaluate(shown), id);
}

/**
 * Two people move the cards of one board at once, on a network that loses, repeats and refuses.
 * One of them has no connection for a while, and meanwhile a stage goes away. At the end both
 * boards and the instance say the same, and each card that only one of them moved is where they
 * put it last.
 */
export async function browserMoves(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "converge-board");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const alex = await signIn(url, instance_id, "alex");
  // Every column and every card is in sight, so that what is not there is missing.
  const viewport = { width: 1900, height: 1000 };
  const visits = await Promise.all(
    ["alex", "dev"].map((who) => visit(browser, origin, "North", who, viewport)),
  );
  const contexts = visits.map(({ context }) => context);
  for (const { page } of visits) await page.close();
  const chosen = process.env["SNOWBLOCKS_SEEDS"]?.split("-").map(Number) ?? [0, 2];
  for (let seed = chosen[0]!; seed < chosen[1]!; seed++) {
    const name = `Board ${String(seed)}`;
    database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${name}', id, gen_random_uuid()::text, false FROM accounts WHERE username='alex' RETURNING id)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT w.id, a.id, r.role FROM w, accounts a
        JOIN (VALUES ('alex', 'owner'), ('dev', 'editor')) AS r(person, role) ON r.person = a.username`);
    const owner = await alex.enter(name);
    const address = `${origin}/instances/${instance_id}/workspaces/${owner.context.workspace_id}`;
    console.log(JSON.stringify(await run(seed, address, owner, contexts)));
  }
  await running.stop();
}

async function run(seed: number, address: string, owner: Place, contexts: BrowserContext[]) {
  const started = performance.now();
  const label = `board ${String(seed)}`;
  const tally: Tally = {};
  const { context: workspace } = owner;
  const send = async <T,>(operation: string, body: object) =>
    JSON.parse(await expect(await owner.send(operation, { workspace, ...body }), 200)) as T;
  const operation_id = () => crypto.randomUUID();
  const change = (more: object) =>
    send("records/options/change", { operation_id: operation_id(), list: "stage", ...more });
  const saved = async () => (await send<Pipeline>("crm/pipeline", {})).stages;
  const open = async () => (await saved()).filter(({ ended }) => !ended);

  const trial = crypto.randomUUID();
  await change({
    id: trial,
    add: { name: "Trial", place: { below: (await open()).at(-1)!.stage } },
  });
  const stages = (await open()).map(({ stage }) => stage);
  const company = crypto.randomUUID();
  // Four that only the first one moves, four that only the second one moves, and one for both.
  const ids = Array.from({ length: 9 }, () => crypto.randomUUID());
  await send("records/save", {
    operation_id: operation_id(),
    records: [
      { kind: "company", id: company, add: { name: "Fjell" } },
      ...ids.map((id, at) => ({
        ...{ kind: "deal", id },
        add: { name: `Deal ${String(at)}`, company: { id: company }, stage: stages[at % 3] },
      })),
    ],
  });
  const both = ids[8]!;

  const crashes: string[] = [];
  const strays: string[] = [];
  const people = await Promise.all(
    contexts.map(async (context, at) => {
      const page = await context.newPage();
      page.on("pageerror", (error) => crashes.push(String(error)));
      const net = await network(page, random(seed * 131 + at), tally, {});
      await page.goto(`${address}?page=crm-deals`);
      const card = page.locator(`[id="card-${both}"]`);
      await card.waitFor().catch(async (error: unknown) => missing(page, both, error));
      const own: string[] = ids.slice(at * 4, at * 4 + 4);
      // Whoever took a card out of the stage that goes away can be too late, and is told so.
      const late = new Set<string>();
      const answers: string[] = [];
      page.on("request", (request) => {
        if (!request.url().endsWith("/records/save")) return;
        const { records } = request.postDataJSON() as Saving;
        for (const { id } of records)
          if (id !== both && !own.includes(id))
            strays.push(`${String(at)} moved ${id} of the other`);
      });
      page.on("response", (response) => {
        if (!response.url().endsWith("/records/save")) return;
        const { records } = response.request().postDataJSON() as Saving;
        for (const { id, edit = [] } of records) {
          answers.push(`${String(response.status())} ${id} ${JSON.stringify(edit)}`);
          if (response.status() === 409 && edit[0]?.saw === trial)
            late.add(`${id} ${edit[0].want}`);
        }
      });
      const chance = random(seed * 31 + at);
      const last = new Map<string, string>();
      const move = async (id: string) => {
        const stage = await moveOne(page, id, chance);
        if (id !== both && stage) last.set(id, stage);
      };
      return { page, net, own, chance, last, late, answers, move };
    }),
  );
  const [stays, leaves] = people as [(typeof people)[0], (typeof people)[0]];
  const some = async ({ own, chance, move }: typeof stays, times: number) => {
    for (let at = 0; at < times; at++) await move(chance.upTo(5) ? chance.pick(own) : both);
  };
  await Promise.all(people.map((one) => some(one, 6)));

  await leaves.net.cut(true);
  // They put one into the stage that goes away, and another one goes on from there.
  for (const [at, goal] of [trial, trial, stages[0]!].entries()) {
    const id = leaves.own[Math.min(at, 1)]!;
    await leaves.page.locator(`[id="card-${id}"]`).click({ button: "right" });
    const goes = leaves.page.getByRole("menuitem", { name: "Move to" });
    await goes.press("Enter");
    const names = leaves.page.getByRole("menu").last().getByRole("menuitem");
    const label = await leaves.page
      .locator(`section[data-stage="${goal}"]`)
      .getAttribute("aria-label");
    const item = names.filter({ hasText: new RegExp(`^${label!}$`) });
    // It can be there already.
    if (await item.count()) await item.press("Enter");
    else
      await leaves.page.keyboard.press("Escape").then(() => leaves.page.keyboard.press("Escape"));
    leaves.last.set(id, goal);
    await delay(100);
  }
  await Promise.all([
    some(stays, 5),
    leaves.move(leaves.own[2]!).then(() => leaves.move(leaves.own[3]!)),
    change({ id: trial, remove: { to: stages[1] } }),
  ]);
  const without = await leaves.page.evaluate(shown);
  assert(columnOf(without, leaves.own[0]!) === trial, `${label}: moved without a connection`);
  await leaves.net.cut(false);
  await Promise.all(people.map((one) => some(one, 4)));
  for (const { net } of people) net.calm();

  let problems: string[] = [];
  const until = Date.now() + 25_000;
  do {
    await delay(300);
    const now = Object.fromEntries((await open()).map(({ stage, ids }) => [stage, ids]));
    const seen = await Promise.all(people.map(({ page }) => page.evaluate(shown)));
    problems = seen.flatMap((columns, at) =>
      isDeepStrictEqual(columns, now)
        ? []
        : [`${String(at)} shows ${JSON.stringify(columns)}, but it is ${JSON.stringify(now)}`],
    );
    for (const [at, { last, late, answers, page }] of people.entries()) {
      for (const [id, stage] of last)
        if (stage !== trial && columnOf(now, id) !== stage && !late.has(`${id} ${stage}`))
          problems.push(
            `${String(at)} moved ${id} to ${stage}, but it is in ${String(columnOf(now, id))}: ${answers.filter((one) => one.includes(id)).join(", ")}`,
          );
      if (await page.getByText("Not saved").count()) problems.push(`${String(at)} still saves`);
    }
    const left = Object.values(now).flat().toSorted();
    if (!isDeepStrictEqual(left, ids.toSorted())) problems.push("A card is lost, or there twice");
  } while (problems.length && Date.now() < until);
  const names = stages.map((stage, at) => `${String(at)} is ${stage}`).join(", ");
  problems.push(...crashes, ...strays);
  assert(!problems.length, `${label} (${names}):\n${problems.join("\n")}`);
  const now = await saved();
  for (const { last, late } of people)
    for (const [id, stage] of last)
      if (late.has(`${id} ${stage}`) && !now.find((one) => one.stage === stage)?.ids.includes(id))
        count(tally, "too late out of the stage that went away");
  for (const { page } of people) await page.close();
  return { board: seed, tally, ms: Math.round(performance.now() - started) };
}
