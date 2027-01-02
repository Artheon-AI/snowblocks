import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { Changing } from "@/features/records/large/changing";
import { LargePage } from "@/features/records/large/page";
import { createRecords } from "@/sync/records/records";
import type { Field, Job, News, Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "./native-blocks/crm/in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
const fields = [
  { ...about("status", "Status"), type: "choice", options: [] },
  { ...about("owner", "Owner"), type: "person" },
] as Field[];
const mara = { account_id: "mara", username: "mara", name: "Mara Lind", left: false };
const MANY = 12_000;

/** Nora's page, with a large change on the server that a test moves on. */
async function open(first: Partial<Job>, { role = "editor", looks = false } = {}) {
  let job: Job = {
    ...{ id: "job", run: "run", account_id: "nora", kind: "contact", fields: ["status"] },
    ...{ state: "running", total: MANY, done: 0, changed: 0, skipped: 0, same: 0, reasons: [] },
    ...first,
  };
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const read: string[][] = [];
  const stopped: string[] = [];
  const requests = new Proxy(
    {
      fields: () => Promise.resolve(fields),
      read(ids) {
        read.push(ids);
        const records = ids.map((id) => ({ kind: "contact", id, version: 1, name: `Name ${id}` }));
        return Promise.resolve({ ...point, ...nobody, records });
      },
      job: () => Promise.resolve(job),
      stopJob(id) {
        stopped.push(id);
        return Promise.resolve((job = { ...job, state: "stopped", reason: "stopped" }));
      },
      undo: (undo) =>
        Promise.resolve({
          ...{ ...point, ...nobody, undo, changes: 1, records: job.changed, job },
          ...{ left: job.state === "done" ? 0 : 1, stayed: [], stayed_count: 0 },
        }),
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const own = new Map(job.account_id === "nora" ? [["job", ""]] : []);
  const records = createRecords(kinds, requests, {
    ...{ restored: () => {}, unsaved: () => {}, own, me: "nora" },
  });
  await records.learn("contact");
  // Only a page that has read something gets the news.
  records.show(["first"]);
  await expect.poll(() => records.get("first")).toBeDefined();
  const opened: Opened[] = [];
  const members = [
    { account_id: "nora", username: "nora", name: "Nora Berg", role },
    { ...mara, role: "editor" },
  ];
  await render(
    <InCrm {...{ records, members, role, opened }} canEdit={role !== "viewer"}>
      <section aria-label="Contacts">
        <Changing kind="contact" />
      </section>
      <section aria-label="Deals">
        <Changing kind="deal" />
      </section>
      {looks && <LargePage id="job" entry={undefined} />}
    </InCrm>,
  );
  /** The server got so far, and says so. */
  const step = (more: Partial<Job> = {}) => {
    job = { ...job, ...more };
    const { id, account_id, kind, fields, total, done, changed, skipped, same, state } = job;
    const numbers = { total, done, changed, skipped, same };
    const ended = state !== "running" && state !== "waiting";
    const progress = [{ id, account_id, kind, fields, ...numbers, ended }];
    const news = { ...point, known: true, changed: [], many: [], progress };
    records.hear({ ...point, seen: [] }, news as unknown as News);
  };
  step();
  return { records, step, opened, read, stopped };
}
const message = page.getByRole("dialog");
/** Everything that the message says, and then its buttons. */
const reads = (...lines: string[]) =>
  expect
    .poll(() => {
      const box = document.querySelector("[role=dialog]");
      const all = [...(box?.querySelectorAll("p, button") ?? [])];
      return all.map((one) => one.textContent?.trim()).filter(Boolean);
    })
    .toEqual(lines);

it("says how far it is, and what became of it with the way back", async () => {
  const p = await open({});
  await reads("Changing Status, 0 of 12,000", "Stop");
  p.step({ done: 4250, changed: 4250 });
  await reads("Changing Status, 4,250 of 12,000", "Stop");
  const bar = message.getByRole("progressbar");
  await expect.element(bar).toHaveAttribute("aria-valuenow", "4250");
  p.step({ state: "done", done: MANY, changed: 11_980, skipped: 20 });
  await reads("Status changed for 11,980 contacts", "20 were skipped", "Undo", "Look");
  await expect.element(bar).not.toBeInTheDocument();
  await message.getByRole("button", { name: "Look" }).click();
  expect(p.opened).toEqual([{ place: "crm-changes-run" }]);
  await expect.element(message).not.toBeInTheDocument();
});

it("says whom it waits for, and where somebody stopped it", async () => {
  const p = await open({ state: "waiting", waiting_for: mara });
  await reads("Waiting for Mara’s change", "Stop");
  p.step({ state: "running", waiting_for: null, done: 4250, changed: 4250 });
  await reads("Changing Status, 4,250 of 12,000", "Stop");
  await message.getByRole("button", { name: "Stop" }).click();
  await reads("Stopped after 4,250 of 12,000 contacts", "Undo", "Look");
  expect(p.stopped).toEqual(["job"]);
});

it("says in plain words why it ended by itself", async () => {
  const ended = { state: "failed", done: 500, changed: 500 } as const;
  const p = await open({ ...ended, reason: "field_removed" });
  const after = "Ended after 500 of 12,000 contacts";
  await reads(after, "Somebody deleted the field meanwhile.", "Undo", "Look");
  const whys = {
    option_removed: "Somebody removed meanwhile what it was changing to.",
    cannot_edit: "You can no longer change records.",
    erased: "Somebody who is in it was erased meanwhile.",
    not_saved: "The rest could not be saved.",
  };
  for (const [reason, why] of Object.entries(whys)) {
    p.step({ reason: reason as never });
    // Only the whole job has the reason.
    p.records.jobs.take({ ...p.records.jobs.get("job")!, reason: reason as never });
    await reads(after, why, "Undo", "Look");
  }
});

it("goes on with an undo that somebody stopped", async () => {
  const p = await open({ undoes: "before", fields: [] });
  await reads("Undoing, 0 of 12,000", "Stop");
  p.step({ state: "stopped", done: 500, changed: 500 });
  await reads("Stopped undoing after 500 of 12,000 contacts", "Go on", "Look");
});

it("tells everybody who changes what they look at, and nobody else gets the message", async () => {
  const p = await open({ account_id: "mara", done: 250 }, { role: "editor", looks: true });
  const foot = page.getByRole("region", { name: "Contacts" });
  await expect.element(foot).toHaveTextContent("Mara is changing 12,000 contacts");
  await expect.element(page.getByRole("region", { name: "Deals" })).toBeEmptyDOMElement();
  await expect.element(page.getByText("250 of 12,000", { exact: true })).toBeVisible();
  expect(message.elements()).toEqual([]);
  expect(page.getByRole("button", { name: /Stop|Undo/ }).elements()).toEqual([]);
  p.step({ state: "done", done: MANY });
  await expect.element(foot).toBeEmptyDOMElement();
});

it("lets only an Admin stop the change of somebody else", async () => {
  const p = await open({ account_id: "mara" }, { role: "admin", looks: true });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect.element(page.getByText("Stopped after 0 of 12,000.")).toBeVisible();
  expect(p.stopped).toEqual(["job"]);
  expect(message.elements()).toEqual([]);
});

it("counts what was skipped for each reason, and asks only for the names that it shows", async () => {
  const some = (count: number, reason: string) =>
    Array.from({ length: count }, (_, at) => ({ id: `${reason}-${String(at)}`, reason }));
  const reasons = [...some(2, "trashed"), ...some(3000, "changed")] as Job["reasons"];
  const ended = { state: "done", done: MANY, changed: 8998, skipped: 3002, reasons } as const;
  const p = await open(ended, { looks: true });
  const changed = page.getByRole("region", { name: "3,000 contacts changed since" });
  await expect.element(changed.getByText("Name changed-19")).toBeVisible();
  await expect.element(page.getByText("2 contacts are in the trash")).toBeVisible();
  expect(changed.getByRole("listitem").elements()).toHaveLength(20);
  expect(new Set(p.read.flat()).size).toBe(23);
  await changed.getByRole("button", { name: "Show 100 more of 2,980" }).click();
  await expect.element(changed.getByText("Name changed-119")).toBeVisible();
  expect(new Set(p.read.flat()).size).toBe(123);
});
