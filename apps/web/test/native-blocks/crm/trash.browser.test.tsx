import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds, recordKinds } from "@/features/native-blocks/crm/kinds";
import { TrashWindow } from "@/features/native-blocks/crm/trash-window";
import { Messages } from "@/features/records/messages";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { Field, Mentions, RecordData } from "@/sync/records/types";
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
    mentions = () => ({ mentions: [], count: 0, along: {}, shared: [] }),
  }: { refuses?: "not_trashed"; mentions?: () => Mentions | undefined } = {},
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
          records: [...trash, ...there].filter(({ id }) => ids.includes(id)),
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
      keepRun: () => Promise.resolve(undefined),
      mentions: () => Promise.resolve(mentions()),
      stays: () => Promise.resolve({}),
      subjects: () => Promise.resolve(undefined),
      erase: (_, id) => {
        asked.push(["erase", id]);
        return Promise.resolve(refuses ? { problem: refuses } : leave(id));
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
        kinds={recordKinds}
        {...{ people, records, ...role }}
        open={(_, id) => void asked.push(["open", id])}
        beside={() => {}}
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
  await expect.poll(() => said(1)).toContain("Contact, 27 days left");
  return asked;
}
const lines = page.getByRole("list", { name: "Deleted records" }).getByRole("listitem");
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
  expect(asked).toEqual([["erase", "ida"]]);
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
  ...{ words: ["Ida"], ...more },
});

it("lists first what only a person can judge, and leads there", async () => {
  const note = `${"They said that it is too early for them. ".repeat(3)}Ida will call.`;
  const mentions = () => ({
    mentions: [
      named("one", { name: "Ida's pilot", text: "Ida's pilot" }),
      named("two", { field: "emails", text: note, trashed: true }),
    ],
    count: 60,
    along: {},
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

it("says so when nobody knows what names them", async () => {
  let answer: Mentions | undefined;
  await open({ canEdit: true, canErase: true }, { mentions: () => answer });
  await button("Erase Ída Falk now").click();
  await expect.element(page.getByText(/^Could not look for texts/)).toBeVisible();
  answer = { mentions: [], count: 0, along: {}, shared: [] };
  await button("Retry").click();
  await expect.element(page.getByText(/^Could not look for texts/)).not.toBeInTheDocument();
  expect(page.getByRole("region", { name: "Look at these first" }).query()).toBeNull();
});
