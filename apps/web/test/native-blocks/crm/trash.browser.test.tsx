import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { allKinds, kinds } from "@/features/native-blocks/crm/kinds";
import { TrashWindow } from "@/features/native-blocks/crm/trash-window";
import { Messages } from "@/features/records/messages";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { Field, Mentions, Problem, RecordData } from "@/sync/records/types";
import { own } from "../../own-fields";
import "@/styles/globals.css";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "emails", name: "Email addresses", ...about, type: "email", most: 20 },
  { field: "main_email", name: "Main", ...about, type: "main", of: "emails" },
  { field: "domains", name: "Domains", ...about, type: "domain", most: 20 },
  { field: "main_domain", name: "Main", ...about, type: "main", of: "domains" },
];
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** The trash of a workspace with two contacts and a company in it. */
async function open(
  role: { canEdit: boolean; canErase: boolean },
  {
    refuses,
    erase = () => Promise.resolve(refuses && { problem: refuses }),
    more = [],
    others = [],
    mentions = () => going({}),
    deleted = [],
    takenName = false,
  }: {
    refuses?: "not_trashed";
    /** Nothing where it is erased, and `undefined` in the answer where nobody answered. */
    erase?: () => Promise<{ problem: Problem } | "lost" | undefined>;
    more?: RecordData[];
    /** What a page has to ask for before it knows it. */
    others?: RecordData[];
    mentions?: () => Mentions | undefined | Promise<Mentions | undefined>;
    /** Fields of companies. */
    deleted?: Field[];
    /** Another field has the name by now. */
    takenName?: boolean;
  } = {},
) {
  let revision = 1;
  const contact = (id: string, name: string, days: number) => {
    const [emails, version] = [[`${id}@holm.example`], 1];
    const is = { kind: "contact", id, version, name, emails, main_email: emails[0] };
    return { ...is, trashed_at: daysAgo(days) } as RecordData;
  };
  let there: RecordData[] = [];
  const berg = { kind: "company", id: "berg", version: 1, name: "Berg s.r.o." };
  let trash = [
    ...[contact("ida", "Ída Falk", 3.5), contact("nobody", "", 29.5)],
    { ...berg, trashed_at: daysAgo(1.5) } as RecordData,
    ...more,
  ];
  const point = () => ({ revision, mark: String(revision), linked: [], people: [] });
  const asked: unknown[] = [];
  const nothing = () => Promise.resolve(undefined);
  const leave = (id: string) => {
    revision++;
    trash = trash.filter((one) => one.id !== id);
    return { revision, mark: String(revision) };
  };
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        large: () => Promise.resolve(undefined),
        job: () => Promise.resolve(undefined),
        stopJob: () => Promise.resolve(undefined),
        add: nothing,
        undo: nothing,
        save: nothing,
      },
      history: nothing,
      list: ({ kind, trash: isTrash }) => {
        const all = isTrash ? trash.filter((one) => one.kind === kind) : [];
        const list = { records: all, count: all.length, next: null, depends_on: [kind] };
        return Promise.resolve({ ...point(), ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...point(),
          records: [...trash, ...there, ...others].filter(({ id }) => ids.includes(id)),
        }),
      fields: () => Promise.resolve(fields),
      move: (_, [one], to) => {
        asked.push([to, one!.id]);
        const { trashed_at: _at, ...back } = trash.find(({ id }) => id === one!.id)!;
        there = [{ ...back, version: 2 }];
        return Promise.resolve({ ...leave(one!.id), taken: [] });
      },
      change: () => Promise.resolve(undefined),
      put: () => Promise.resolve(undefined),
      run: () => Promise.resolve(undefined),
      option: () => Promise.resolve(undefined),
      field: (_, change) => {
        asked.push(["restore" in change ? "restore" : "erase", change.kind]);
        if (takenName) return Promise.resolve({ problem: "field_name_taken" });
        deleted = [];
        return Promise.resolve({ ...leave(""), field: "own.choice", name: "Tier" });
      },
      keepRun: () => Promise.resolve(undefined),
      trashedFields: (kind) => Promise.resolve(kind === "company" ? deleted : []),
      countedFields: () => Promise.resolve(undefined),
      mentions: () => Promise.resolve(mentions()),
      stays: () => Promise.resolve({}),
      subjects: () => Promise.resolve(undefined),
      erase: async (_, id, saw) => {
        asked.push(["erase", id, ...(saw ? [saw] : [])]);
        const answer = await erase();
        return answer === "lost" ? undefined : (answer ?? leave(id));
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  await page.viewport(1000, 700);
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider
        kinds={allKinds}
        {...{ people, records, ...role }}
        open={(_, id) => void asked.push(["open", id])}
        beside={() => {}}
        onTimeline={{ file: { Line: () => null, Look: ({ id }) => <p>A look at {id}</p> } }}
      >
        <Toast.Provider>
          <Dialog.Root defaultOpen>
            <Dialog.Portal>
              <TrashWindow close={() => void asked.push(["close"])} finalFocus={() => null} />
            </Dialog.Portal>
          </Dialog.Root>
          <Messages />
        </Toast.Provider>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  await expect.element(page.getByText("Contact, 27 days left")).toBeVisible();
  return asked;
}
const lines = page.getByRole("list", { name: "In the trash" }).getByRole("listitem");
const said = (at: number) => lines.elements()[at]?.textContent;
const button = (name: string) => page.getByRole("button", { name, exact: true });

it("says what is in the trash, the last one first, and brings it back", async () => {
  const asked = await open({ canEdit: true, canErase: false });
  expect(said(0)).toContain("Berg s.r.o.Company, 29 days left");
  expect(said(2)).toContain("Contact, 1 day left");
  // Only the Owner and Admins erase.
  expect(button("Erase Ída Falk now").query()).toBeNull();
  await button("Restore Ída Falk").click();
  await expect.element(page.getByText("Ída Falk is back")).toBeVisible();
  await expect.poll(() => lines.elements()).toHaveLength(2);
  expect(asked).toEqual([["back", "ida"]]);
});

it("offers a Viewer nothing but to read", async () => {
  await open({ canEdit: false, canErase: false });
  expect(lines.getByRole("button").elements()).toHaveLength(0);
});

const tier = { ...own("choice", "Tier"), trashed_at: daysAgo(0.5) };

it("lists the fields of the team among the records, and brings one back", async () => {
  const asked = await open({ canEdit: true, canErase: false }, { deleted: [tier] });
  expect(said(0)).toContain("TierField of companies, 30 days left");
  expect(said(1)).toContain("Berg s.r.o.");
  expect(button("Erase Tier now").query()).toBeNull();
  await button("Restore Tier").click();
  await expect.element(page.getByText("The field Tier is back")).toBeVisible();
  await expect.poll(() => lines.elements()).toHaveLength(3);
  expect(asked).toEqual([["restore", "company"]]);
});

it("says why a field cannot come back, and keeps it in the trash", async () => {
  const taken = { deleted: [tier], takenName: true };
  await open({ canEdit: true, canErase: true }, taken);
  await button("Restore Tier").click();
  await expect
    .element(page.getByText("Another field is called Tier by now. Rename that one first."))
    .toBeVisible();
  expect(lines.elements()).toHaveLength(4);
});

it("erases a field for whoever may", async () => {
  const asked = await open({ canEdit: true, canErase: true }, { deleted: [tier] });
  await button("Erase Tier now").click();
  const question = page.getByRole("alertdialog", { name: "Erase Tier now?" });
  await expect.element(question.getByText(/This cannot be undone\./)).toBeVisible();
  expect(asked).toEqual([]);
  await question.getByRole("button", { name: "Erase now" }).click();
  await expect.element(page.getByText("The field Tier is erased")).toBeVisible();
  await expect.poll(() => lines.elements()).toHaveLength(3);
});

it("erases only somebody whose name was typed", async () => {
  const asked = await open({ canEdit: true, canErase: true });
  await button("Erase Ída Falk now").click();
  await expect.element(page.getByText("Type Ída Falk to confirm")).toBeVisible();
  await userEvent.keyboard("Ida{Enter}");
  await expect.element(button("Erase now")).toHaveAttribute("aria-disabled", "true");
  expect(asked).toEqual([]);
  await userEvent.keyboard(" falk{Enter}");
  await expect.element(page.getByText("Ída Falk is erased")).toBeVisible();
  await expect.poll(() => lines.elements()).toHaveLength(2);
  expect(asked).toEqual([["erase", "ida", "all"]]);
  // Whoever has no name is called by the address.
  await button("Erase nobody@holm.example now").click();
  await userEvent.keyboard("nobody@holm.example{Enter}");
  await expect.poll(() => lines.elements()).toHaveLength(1);
});

it("says so when somebody else brought them back before", async () => {
  await open({ canEdit: true, canErase: true }, { refuses: "not_trashed" });
  await button("Erase Ída Falk now").click();
  await userEvent.keyboard("ida falk{Enter}");
  await expect
    .element(page.getByText("This is not in the trash any more, so it stays."))
    .toBeVisible();
});

const named = (id: string, more: object) => ({
  ...{ kind: "deal", id, name: "Pilot", trashed: false, field: "name", text: "Pilot" },
  ...{ marks: [{ from: 0, to: 3 }], ...more },
});

it("lists first what only a person can judge, and leads there", async () => {
  const note = `${"They said that it is too early for them. ".repeat(3)}Ida will call.`;
  const mentions = () => ({
    mentions: [
      named("one", { name: "Ida's pilot", text: "Ida's pilot" }),
      named("two", {
        field: "emails",
        text: note,
        marks: [{ from: note.indexOf("Ida"), to: note.indexOf("Ida") + 3 }],
        trashed: true,
      }),
    ],
    count: 60,
    elsewhere: { mentions: [], count: 0 },
    along: {},
    goes: "all",
    shared: [],
  });
  const asked = await open({ canEdit: true, canErase: true }, { mentions });
  await button("Erase Ída Falk now").click();
  const first = page.getByRole("region", { name: "Look at these first" });
  await expect.element(first.getByText("and 58 more")).toBeVisible();
  const links = first.getByRole("link");
  expect(links.elements().map((one) => one.textContent)).toEqual([
    "Ida's pilot",
    "Pilot, in the trashEmail addresses: …said that it is too early for them. Ida will call.",
  ]);
  // Whoever goes on types the name as always.
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await links.first().click();
  expect(asked).toEqual([["close"], ["open", "one"]]);
  await expect.element(first).not.toBeInTheDocument();
});

it("marks only what stays, and not the same word in a whole name", async () => {
  const text = "📞 Ida Falk and Other spoke. Ida will write.";
  const marks = [{ from: 28, to: 31 }];
  const mentions = () =>
    going({ mentions: [named("note", { kind: "note", field: "text", text, marks })], count: 1 });
  await open({ canEdit: true, canErase: true }, { mentions });
  await button("Erase Ída Falk now").click();
  const line = page.getByRole("region", { name: "Look at these first" }).getByRole("listitem");
  await expect.element(line.getByText(/spoke/)).toHaveTextContent(text);
  const marked = [...line.element().querySelectorAll("b")];
  expect(marked.map((one) => [one.textContent, one.nextSibling?.textContent])).toEqual([
    ["Ida", " will write."],
  ]);
});

it("leads to a note, a task and a file that keep the name", async () => {
  const entry = (kind: string, more = {}) => named(kind, { kind, name: `A ${kind}`, ...more });
  const mentions = () =>
    going({
      mentions: [entry("note"), entry("task"), entry("file"), entry("task", { trashed: true })],
      count: 4,
    });
  const asked = await open({ canEdit: true, canErase: true }, { mentions });
  const first = page.getByRole("region", { name: "Look at these first" });
  for (const [at, kind] of ["file", "note", "task"].entries()) {
    await button("Erase Ída Falk now").click();
    await expect.poll(() => first.getByRole("listitem").elements()).toHaveLength(4);
    const ways = first.getByRole("button");
    expect(ways.elements()).toHaveLength(3);
    await ways.nth([2, 0, 1][at]!).click();
    if (kind === "file") {
      await expect.element(page.getByText("A look at file")).toBeInTheDocument();
      // The question stays under it.
      await expect.element(first).toBeInTheDocument();
      await button("Cancel").click();
    } else expect(asked.splice(0)).toEqual([["close"], ["open", kind]]);
  }
});

it("lets nobody erase before it is known what goes", async () => {
  let answer: Mentions | undefined;
  await open({ canEdit: true, canErase: true }, { mentions: () => answer });
  await button("Erase Ída Falk now").click();
  await expect.element(page.getByText(/^Could not find out what goes/)).toBeVisible();
  await page.getByRole("textbox").fill("ida falk");
  await expect.element(button("Erase now")).toHaveAttribute("aria-disabled", "true");
  answer = going({});
  await button("Retry").click();
  await expect.element(page.getByText(/^Could not find out what goes/)).not.toBeInTheDocument();
  expect(page.getByRole("region", { name: "Look at these first" }).query()).toBeNull();
  await expect.element(button("Erase now")).not.toHaveAttribute("aria-disabled", "true");
});

const going = (more: Partial<Mentions>): Mentions => ({
  mentions: [],
  count: 0,
  along: {},
  goes: "all",
  shared: [],
  elsewhere: { mentions: [], count: 0 },
  ...more,
});

it("says how much goes with somebody, and leads into the files that stay", async () => {
  const shared = [
    { id: "offer", name: "Offer.pdf" },
    { id: "plan", name: "Plan.txt" },
  ];
  const mentions = () => going({ along: { company: 0, file: 1, note: 3, task: 2 }, shared });
  await open({ canEdit: true, canErase: true }, { mentions });
  await button("Erase Ída Falk now").click();
  const window = page.getByRole("alertdialog");
  await expect.element(window.getByText("2 tasks, 3 notes and 1 file go with them.")).toBeVisible();
  await expect
    .element(window.getByText("2 files are also about others and stay. Look into them."))
    .toBeVisible();
  await window.getByRole("button", { name: "Plan.txt" }).click();
  await expect.element(page.getByText("A look at plan")).toBeInTheDocument();
});

it("shows the whole name elsewhere apart, and waits for nobody who writes there", async () => {
  const call = named("call", { kind: "task", name: "Call Ida Falk", text: "Call Ida Falk" });
  const others = [{ kind: "task", id: "call", version: 1, name: "Call Ida Falk" } as RecordData];
  const answer = going({
    elsewhere: { mentions: [call, { ...call, text: "… Ida Falk" }], count: 53 },
  });
  let times = 0;
  // The page learns of a change in that task as soon as it has it, and the second answer never comes.
  const mentions = () => (times++ ? new Promise<undefined>(() => {}) : answer);
  const asked = await open({ canEdit: true, canErase: true }, { mentions, others });
  await button("Erase Ída Falk now").click();
  const elsewhere = page.getByRole("region", { name: "Contact details elsewhere" });
  await expect
    .element(
      elsewhere.getByText(/^Their name, address, number or profile is also in these, and stays/),
    )
    .toBeVisible();
  await expect.element(elsewhere.getByText("and 51 more")).toBeVisible();
  expect(elsewhere.getByRole("button").elements()).toHaveLength(2);
  expect(page.getByRole("region", { name: "Look at these first" }).query()).toBeNull();
  await expect.poll(() => times).toBe(2);
  await userEvent.keyboard("ida falk{Enter}");
  await expect.element(page.getByText("Ída Falk is erased")).toBeVisible();
  expect(asked).toEqual([["erase", "ida", "all"]]);
});

it("asks again when something else would go by now", async () => {
  let goes = "before";
  let notes = 1;
  const asked = await open(
    { canEdit: true, canErase: true },
    {
      mentions: () => going({ goes, along: { note: notes } }),
      erase: () => {
        if (goes === "after") return Promise.resolve(undefined);
        [goes, notes] = ["after", 2];
        return Promise.resolve({ problem: "changed" });
      },
    },
  );
  await button("Erase Ída Falk now").click();
  await expect.element(page.getByText("1 note goes with them.")).toBeVisible();
  await userEvent.keyboard("ida falk{Enter}");
  await expect.element(page.getByText(/^Something was added or taken away/)).toBeVisible();
  await expect.element(page.getByText("2 notes go with them.")).toBeVisible();
  await button("Erase now").click();
  await expect.element(page.getByText("Ída Falk is erased")).toBeVisible();
  expect(asked).toEqual([
    ["erase", "ida", "before"],
    ["erase", "ida", "after"],
  ]);
});

it("erases once, however often somebody presses", async () => {
  let answer: (said: undefined) => void = () => {};
  const asked = await open(
    { canEdit: true, canErase: true },
    { erase: () => new Promise((resolve) => void (answer = resolve)) },
  );
  await button("Erase Ída Falk now").click();
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await userEvent.keyboard("ida falk{Enter}{Enter}");
  await expect.element(button("Erasing…")).toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard("{Enter}");
  // Nobody has to wait for it, and nothing else can be done with it meanwhile.
  await button("Close").click();
  await expect.element(button("Restore Ída Falk")).toHaveAttribute("aria-disabled", "true");
  answer(undefined);
  await expect.element(page.getByText("Ída Falk is erased")).toBeVisible();
  expect(asked).toHaveLength(1);
});

it("does not say that it is erased when nobody answered", async () => {
  await open({ canEdit: true, canErase: true }, { erase: () => Promise.resolve("lost") });
  await button("Erase Berg s.r.o. now").click();
  await userEvent.keyboard("berg s.r.o.{Enter}");
  await expect
    .element(page.getByText("Could not confirm that Berg s.r.o. is erased"))
    .toBeVisible();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  await expect.element(button("Try again")).toBeVisible();
});

it("erases a note without a name to type", async () => {
  const note = { kind: "note", id: "note", version: 1, name: "Untitled", trashed_at: daysAgo(1) };
  const asked = await open({ canEdit: true, canErase: true }, { more: [note as RecordData] });
  expect(said(0)).toContain("Untitled noteNote, 29 days left");
  await button("Erase Untitled note now").click();
  await expect.element(page.getByText("This cannot be undone.", { exact: true })).toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
  await button("Erase now").click();
  await expect.element(page.getByText("Untitled note is erased")).toBeVisible();
  expect(asked).toEqual([["erase", "note"]]);
});
