// A day of follow-ups: two people finish tasks, say what comes next, and add a note and a file. The
// page of the company tells it all to a third one, each thing once, and nobody loses a word.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const screen = { width: 1280, height: 900 };
/** Longer than a page waits before it reads again. */
const long = { timeout: 15_000 };

/** The notes, tasks and files that a page tells of, the newest first. Runs in the page. */
const told = () =>
  [...document.querySelectorAll('[aria-label="Activity"] > li')]
    .map((line) => {
      // A file name that can be too long stands there in parts.
      const file = line.querySelector<HTMLElement>("p button[title]");
      const says = (line.querySelector("p")?.textContent ?? "").replace(
        file?.textContent ?? "",
        file?.title ?? "",
      );
      const title = line.querySelector("button[aria-expanded] > span")?.textContent;
      return title && says.includes("wrote a note") ? `${says}: ${title}` : says;
    })
    .filter((says) => /(finished|wrote a note|added .+\.\w+)/.test(says));

export async function browserFollowUps(database: Postgres, browser: Browser) {
  const store = path.join(database.socket, "attachments");
  mkdirSync(store);
  const { running, instance_id } = await seedTeam(database, "follow-ups-browser", undefined, {
    SNOWBLOCKS_FILES: store,
  });
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const member = (name: string) => members.find(({ username }) => username === name)!;
  await expect(await north.change(member("dev"), "viewer"), 204);
  const [berg, ida, harbour] = [1, 2, 3].map(() => crypto.randomUUID()) as [string, string, string];
  const task = (title: string, kind: string, id: string) => ({
    ...{ kind: "task", id: crypto.randomUUID() },
    // It belongs to somebody else than the one who finishes it.
    add: { title, owner: member("cam").account_id, about: [{ kind, id }] },
  });
  const records = [
    { kind: "company", id: berg, add: { name: "Berg" } },
    { id: ida, add: { first_name: "Ida", companies: [{ id: berg }] } },
    {
      ...{ kind: "deal", id: harbour },
      add: {
        ...{ name: "Harbour", company: berg, contacts: [{ id: ida }] },
        owner: member("cam").account_id,
      },
    },
    ...[task("Call Ida", "contact", ida), task("Send the offer", "deal", harbour)],
  ];
  await expect(await saveContacts(north, records as never), 200);

  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const open = async (page: Page, kind: string, id: string, tab: string) => {
    await page.goto(`${at}?page=record-${kind}-${id}`);
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
  };
  const [alex, cam, dev] = await Promise.all(
    ["alex", "cam", "dev"].map((who) => visit(browser, at, "North", who, screen)),
  );
  const [hers, theirs, viewer] = [alex!.page, cam!.page, dev!.page];
  const tells = async (page: Page, want: string[]) => {
    for (const end = Date.now() + 15_000; ; await delay(50)) {
      const all = await page.evaluate(told);
      if (JSON.stringify(all) === JSON.stringify(want)) return;
      assert(Date.now() < end, `It tells ${JSON.stringify(all)}, not ${JSON.stringify(want)}`);
    }
  };
  /** Everybody who looks at the company reads the same. */
  const both = (...want: string[]) =>
    Promise.all([theirs, viewer].map((page) => tells(page, want)));
  await Promise.all([theirs, viewer].map((page) => open(page, "company", berg, "Activity")));
  await both();

  // A call, and what comes next after the last task of a deal.
  await open(hers, "contact", ida, "Tasks");
  await hers.getByRole("button", { name: "Finish Call Ida" }).click();
  await both("alex finished Call Ida");
  await open(hers, "deal", harbour, "Tasks");
  await hers.getByRole("button", { name: "Finish Send the offer" }).click();
  await hers.getByPlaceholder("What comes next?").waitFor();
  await hers.keyboard.type("Visit the harbour, tomorrow");
  await hers.keyboard.press("Enter");
  await hers.getByRole("listitem", { name: "Visit the harbour", exact: true }).waitFor();
  await both("alex finished Send the offer", "alex finished Call Ida");

  // A file, and a note that two people write in.
  await open(hers, "contact", ida, "Files");
  const offer = { name: "Offer.txt", mimeType: "text/plain", buffer: Buffer.from("An offer") };
  await hers.getByLabel("Files to add").setInputFiles(offer);
  const before = ["alex added Offer.txt", "alex finished Send the offer", "alex finished Call Ida"];
  await both(...before);
  await open(hers, "contact", ida, "Notes");
  await hers.getByRole("button", { name: "New note" }).click();
  await hers.getByRole("textbox", { name: "Title of the note" }).fill("The visit");
  const text = (page: Page) => page.getByRole("textbox", { name: "Note", exact: true });
  await text(hers).click();
  await hers.keyboard.type("From alex");
  await hers.keyboard.press("Enter");
  await hers.keyboard.type("From cam");
  const all = ["alex wrote a note: The visit", ...before];
  await both(...all);

  // It opens where it stands, and is the same note. One of them has no connection.
  await theirs.getByRole("button", { name: /^The visit/ }).click();
  const line = (page: Page, words: string) => text(page).locator("p", { hasText: words });
  await line(theirs, "From cam").waitFor(long);
  await cam!.context.setOffline(true);
  await line(theirs, "From cam").click();
  await theirs.keyboard.press("End");
  await theirs.keyboard.type(" and this was written on the train");
  await line(hers, "From alex").click();
  await hers.keyboard.press("End");
  await hers.keyboard.type(" who has a connection");
  await theirs.getByText("Not saved yet").waitFor(long);
  // Meanwhile the line of another task comes, goes and comes, and Cam hears nothing of it.
  const ticks = await visit(browser, at, "North", "alex", screen);
  await open(ticks.page, "deal", harbour, "Tasks");
  const visited = ["alex finished Visit the harbour", ...all];
  const tick = (does: string) =>
    ticks.page.getByRole("button", { name: `${does} Visit the harbour` }).click();
  await tick("Finish");
  await tells(viewer, visited);
  await tick("Reopen");
  await tells(viewer, all);
  await tick("Finish");
  await tells(viewer, visited);
  await cam!.context.setOffline(false);
  await both(...visited);
  const whole = ["From alex who has a connection", "From cam and this was written on the train"];
  for (const page of [hers, theirs])
    for (const words of whole) await line(page, words).waitFor(long);
  // It stayed open below the new line, and the letters went on.
  await theirs.keyboard.type(" home");
  await line(hers, `${whole[1]!} home`).waitFor(long);
  await theirs.getByText("Not saved yet").waitFor({ state: "detached", ...long });
  const saved = database.sql(
    `SELECT text FROM notes WHERE workspace_id='${north.context.workspace_id}'`,
  );
  assert.equal(saved.trim().replace(/\n+/g, "\n"), `${whole[0]!}\n${whole[1]!} home`);

  // One kind alone, and whoever only reads reads all of it and writes nothing.
  const shows = viewer.getByRole("group", { name: "What shows" });
  await shows.getByRole("button", { name: "Tasks" }).click();
  await tells(
    viewer,
    visited.filter((says) => says.includes("finished")),
  );
  await shows.getByRole("button", { name: "Notes" }).click();
  await viewer.getByRole("button", { name: /^The visit/ }).click();
  await viewer.getByRole("article", { name: "The visit" }).getByText(whole[0]!).waitFor();
  assert.equal(await viewer.getByRole("textbox").count(), 0);
  assert.equal(await viewer.getByRole("button", { name: /Undo|Delete/ }).count(), 0);

  // A page that was open all day tells what a new one does.
  await open(viewer, "company", berg, "Activity");
  await both(...visited);
  for (const [kind, id] of [
    ["contact", ida],
    ["deal", harbour],
  ] as const) {
    await open(viewer, kind, id, "Activity");
    // Only a company gathers what is about others.
    const isOfDeal = (says: string) => /offer$|harbour$/.test(says);
    await tells(
      viewer,
      visited.filter((says) => isOfDeal(says) === (kind === "deal")),
    );
  }
  await Promise.all([alex!, cam!, dev!, ticks].map(({ context }) => context.close()));
  await running.stop();
}
