import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { kinds, recordKinds } from "@/features/native-blocks/crm/kinds";
import { ChangesPage } from "@/features/records/changes-page";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { Change, Field, Undone } from "@/sync/records/types";
import "@/styles/globals.css";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "location", name: "Location", ...about, type: "text", longest: 200, lines: false },
];
const people = Array.from({ length: 60 }, (_, at) => ({
  ...{ kind: "contact", id: `c${String(at)}`, version: 1, name: `Name ${String(at)}` },
}));
const nora = { name: "Nora Berg", username: "nora" };
const made = {
  ...{ at: new Date().toISOString(), person: nora, agent: "Helper", source: "agent" },
  ...{ in_force: true, count: 1, run: "run" },
};
const edited = (at: number, more: object = {}) => ({
  ...{ ...made, id: `m${String(at)}`, revision: 1000 - at, entry: "change", kind: "contact" },
  ...{ record_id: people[at]!.id, version: 2, what: "edited" },
  fields: [{ field: "location", before: null, after: "Oslo" }],
  ...more,
});
const one = { kind: "contact", id: "c1", field: "location", because: "changed" } as const;

/** A page about this, on a server with these changes that answers an undo part by part. */
async function open(
  id: string | undefined,
  entries: object[],
  { canEdit = true, undos = new Map<string, string>() } = {},
) {
  const now = { entries, revision: 1000 };
  const answers: ((undone: Partial<Undone> & { counts: number }) => Promise<void>)[] = [];
  const asked: string[] = [];
  const opened: string[] = [];
  const nothing = () => Promise.resolve(undefined);
  const nobody = { linked: [], people: [] };
  const point = () => ({ revision: now.revision, mark: String(now.revision) });
  const engine = createRecords(
    kinds,
    {
      ...{
        list: nothing,
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        add: nothing,
        move: nothing,
        change: nothing,
        erase: nothing,
        run: nothing,
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        put: nothing,
      },
      save: nothing,
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: people.filter((person) => ids.includes(person.id)),
        }),
      fields: () => Promise.resolve(fields),
      history: (_, from) => {
        const at = Number(from ?? 0);
        const some = now.entries.slice(at, at + 25) as Change[];
        const next = at + 25 < now.entries.length ? String(at + 25) : null;
        return Promise.resolve({ ...point(), entries: some, linked: people, people: [], next });
      },
      undo: (undo) => {
        asked.push(undo);
        return new Promise((answer) =>
          answers.push(async ({ counts, ...undone }) => {
            const before = { ...point(), seen: [] };
            now.revision++;
            now.entries = now.entries.map((entry) => {
              const { of_run } = entry as { of_run: object };
              return { ...entry, of_run: { ...of_run, in_force: counts } };
            });
            const none = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
            answer({ undo, ...none, ...nobody, ...point(), ...undone });
            await new Promise((go) => setTimeout(go));
            engine.hear(before, { ...point(), known: true, changed: [], many: ["contact"] });
          }),
        );
      },
    },
    { restored: () => {}, unsaved: () => {}, undos },
  );
  await engine.learn("contact");
  engine.show(["c0"]);
  await expect.poll(() => engine.get("c0")).toBeDefined();
  const team = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  await page.viewport(1200, 700);
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider
        kinds={recordKinds}
        {...{ people: team, canEdit }}
        records={engine}
        open={(_, id) => void opened.push(id)}
        beside={() => {}}
      >
        <div className="flex h-150 w-250 flex-col">
          <ChangesPage id={id} />
        </div>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  return { answers, asked, opened, undos };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });
const lines = () =>
  [...document.querySelectorAll('[aria-label="Activity"] p')].map((p) => p.textContent);
const status = () => document.querySelector("header [role=status]")?.textContent;
const ofRun = (changes: number, in_force = changes, stayed = 0) => ({
  of_run: { changes, in_force, stayed },
});

it("tells a run once among everything, with how much of it counts", async () => {
  const records = people.slice(0, 3).map(({ kind, id }) => ({ kind, id, what: "edited" }));
  const large = { ...made, id: "large", revision: 900, entry: "save", count: 40, records };
  const p = await open(undefined, [
    edited(0, ofRun(340, 160, 3)),
    edited(1, { run: "back", undoes: "x", ...ofRun(12) }),
    edited(2, ofRun(1)),
    { ...large, ...ofRun(1) },
    edited(3, { run: "gone", ...ofRun(5, 0) }),
  ]);
  await expect
    .poll(lines)
    .toEqual([
      "Helper for Nora Berg made 340 changes 180 of 340 undone, but in 3 of them something stayed as it was",
      "Helper for Nora Berg took back 12 changes",
      "Helper for Nora Berg set the location of Name 2 to Oslo",
      "Helper for Nora Berg changed Name 0, Name 1, Name 2 and 37 more",
      "Helper for Nora Berg made 5 changes Undone",
    ]);
  // Nobody takes back what they have not looked at.
  expect(page.getByRole("button", { name: /^Undo/ }).elements()).toHaveLength(2);
  await page.getByRole("link", { name: "Show all 340 changes" }).click();
  await page.getByRole("link", { name: "Show all 40 records" }).click();
  expect(p.opened).toEqual(["run", "large"]);
});

it("takes a run back part by part, and can be stopped and go on", async () => {
  const p = await open(
    "run",
    people.map((_, at) => edited(at, ofRun(1200))),
  );
  await expect.element(page.getByText(/^1,200 changes, the last one today at /)).toBeVisible();
  await button("Undo all").click();
  await expect.element(button("Undoing…")).toBeVisible();
  await p.answers[0]!({ changes: 400, left: 800, counts: 800 });
  await expect.poll(status).toBe("400 of 1,200 changes taken back");
  expect(page.getByRole("progressbar").element().getAttribute("aria-valuenow")).toBe("400");
  await button("Stop").click();
  await expect.element(button("Stopping…")).toBeVisible();
  await p.answers[1]!({ changes: 800, left: 400, counts: 400 });
  await expect.poll(status).toBe("Stopped at 800 of 1,200");
  await button("Go on").click();
  await expect.poll(() => p.answers.length).toBe(3);
  const stayed = [{ ...one, now: "Porto", want: null }];
  await p.answers[2]!({ changes: 1200, stayed, stayed_count: 13, counts: 0 });
  await expect.poll(status).toBe("All of it was taken back, except what stayed");
  const what = page.getByRole("region", { name: "What stayed" }).element().textContent;
  expect(what).toContain("The location of Name 1 stayed Porto.");
  expect(what).toContain("and 12 more");
  expect(page.getByRole("button", { name: /^Undo (all|the)/ }).elements()).toHaveLength(0);
  expect(new Set(p.asked).size).toBe(1);
});

it("goes on after a reload with the undo that was begun", async () => {
  const undos = new Map([["run", "earlier"]]);
  const p = await open("run", [edited(0, ofRun(1200, 700))], { undos });
  await expect.poll(status).toBe("Stopped at 500 of 1,200");
  await button("Go on").click();
  await expect.poll(() => p.asked).toEqual(["earlier"]);
});

it("offers the others once one of them went back, and a Viewer nothing", async () => {
  const run = [edited(0, { ...ofRun(340, 339), in_force: false }), edited(1, ofRun(340, 339))];
  await open("run", run);
  await expect.element(button("Undo the other 339")).toBeVisible();
  await expect.poll(status).toBe("1 of 340 changes taken back");
  expect(button("Undo").elements()).toHaveLength(1);
});

it("shows a Viewer the same without a control", async () => {
  await open("run", [edited(0, ofRun(340))], { canEdit: false });
  await expect.element(page.getByText(/^340 changes, the last one today at /)).toBeVisible();
  expect(page.getByRole("button").elements()).toHaveLength(0);
});

it("offers no way back once a record was erased", async () => {
  await open("gone", [edited(0, { id: "gone", run: null, what: "erased", fields: [] })]);
  await expect.element(page.getByText(/^A change of 1 record, today at /)).toBeVisible();
  expect(page.getByRole("button", { name: /^Undo/ }).elements()).toHaveLength(0);
});

it("offers no way back for what was erased since, and says how much that is", async () => {
  const erased = { ...ofRun(1), erased: 1, fields: [], record_id: "erased" };
  const records = people.slice(0, 2).map(({ kind, id }) => ({ kind, id, what: "added" }));
  const save = { ...made, revision: 900, entry: "save", records, count: 3, ...ofRun(1) };
  const run = (is: object) => ({ of_run: { changes: 3, in_force: 3, stayed: 0, ...is } });
  await open(undefined, [
    edited(0, { ...erased, record_id: "c0" }),
    { ...save, id: "part", erased: 1 },
    { ...save, id: "whole", erased: 3 },
    edited(1, { run: "a", ...run({ erased: 3 }) }),
    edited(2, { run: "b", ...run({ erased: 1, partly_erased: 1 }) }),
    edited(3, { run: "c", ...run({ in_force: 2, erased: 2 }) }),
    // Whoever erased somebody took them out of this one.
    edited(4, { ...ofRun(1), erased: 1 }),
  ]);
  await expect
    .poll(lines)
    .toEqual([
      "Helper for Nora Berg changed Name 0 Erased since",
      "Helper for Nora Berg changed Name 0, Name 1 and 1 more, 1 erased since",
      "Helper for Nora Berg changed Name 0, Name 1 and 1 more Erased since",
      "Helper for Nora Berg made 3 changes Erased since",
      "Helper for Nora Berg made 3 changes, 1 erased since",
      "Helper for Nora Berg made 3 changes 1 of 3 undone, the rest erased since",
      "Helper for Nora Berg set the location of Name 4 to Oslo",
    ]);
  const undo = page.getByRole("button", { name: /^Undo/ });
  expect(undo.elements().map((one) => one.textContent)).toEqual(["Undo the other 2"]);
});

it("takes back what is left of a run of which a part was erased", async () => {
  const run = (is: object) => ({ of_run: { changes: 3, in_force: 3, stayed: 0, ...is } });
  await open("run", [edited(0, run({ partly_erased: 1 }))]);
  await expect.element(button("Undo the rest")).toBeVisible();
  await expect.poll(status).toBe("Some of it was erased since.");
  await cleanup();
  await open("run", [edited(0, run({ erased: 1 }))]);
  await expect.element(button("Undo the other 2")).toBeVisible();
  await cleanup();
  await open("run", [edited(0, { ...run({ erased: 3 }), erased: 1, fields: [] })]);
  await expect.poll(status).toBe("What it changed was erased since.");
  expect(page.getByRole("button", { name: /^Undo/ }).elements()).toHaveLength(0);
});

it("names every record of a change, and takes all of it back at once", async () => {
  const all = people.map((_, at) => edited(at, { ...ofRun(1), id: "large", count: 60 }));
  await open("large", all);
  await expect.element(page.getByText(/^A change of 60 records, today at /)).toBeVisible();
  expect(page.getByRole("button", { name: /^Undo/ }).elements()).toHaveLength(1);
  // The next ones come by themselves.
  await expect
    .poll(() => {
      const box = document.querySelector(".page-scroll")!;
      box.scrollTop = box.scrollHeight;
      return lines().length;
    })
    .toBe(60);
});
