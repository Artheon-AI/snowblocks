import { Dialog } from "@base-ui/react/dialog";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { AddRecord } from "@/features/crm/add-record";
import { kinds } from "@/features/crm/kinds";
import { RecordsPage } from "@/features/crm/records-page";
import { RecordsProvider } from "@/features/records/source";
import type { TableLayout } from "@/features/records/table/layout";
import { AskBeforeLeaving } from "@/sync/losing";
import { createRecords } from "@/sync/records/records";
import type { Added, Field, SimilarTo } from "@/sync/records/types";
import "@/styles/globals.css";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  { ...about("location", "Location"), ...line },
  {
    ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    parts: ["job_title"],
  } as unknown as Field,
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("status", "Status"), type: "choice", options: [] },
];
const people = ["Ada", "Bea", "Cy"].map((name, at) => ({
  ...{ kind: "contact", id: `id-${String(at)}`, version: 1, name, first_name: name },
}));
const only = (...names: string[]): TableLayout => ({
  columns: names.map((name) => ({ name, width: 200 })),
});
type Asked = ComponentProps<typeof RecordsPage>["asked"];

/** All contacts, or the window for a new one, on a server that does what `now` says. */
async function open({ layout = only("name", "main_email"), isAdding = false } = {}) {
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const now = {
    isOffline: false,
    /** An answer to a search waits until somebody lets it go. */
    letGo: [] as (() => void)[],
    similar: { similar: [], links_to: null } as SimilarTo | undefined,
    added: undefined as Added | undefined,
  };
  const sent: object[] = [];
  let saves = 0;
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, history: nothing, move: nothing, undo: nothing, erase: nothing },
      async list({ search }) {
        if (now.isOffline) return undefined;
        if (search) await new Promise<void>((go) => now.letGo.push(go));
        const found = people.filter(({ name }) => name.includes(search ?? ""));
        const answer = { ...point, ...nobody, depends_on: ["contact"], next: null };
        return { ...answer, count: found.length, records: found };
      },
      read: (ids) =>
        Promise.resolve({ ...point, ...nobody, records: people.filter((p) => ids.includes(p.id)) }),
      save: () => (saves++, Promise.resolve({ problem: "invalid" })),
      fields: () => Promise.resolve(fields),
      similar: () => Promise.resolve(now.similar),
      add: (_, all) => {
        sent.push(...all);
        return Promise.resolve(now.added);
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const team = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  const opened: string[] = [];
  function Page({ canEdit }: { canEdit: boolean }) {
    const [asked, ask] = useState<Asked>({ where: [], search: "" });
    const shared = { records, canEdit, people: team };
    return (
      <RecordsProvider {...shared} open={(_, id) => void opened.push(id)}>
        <div className="flex h-96 w-200 flex-col">
          <RecordsPage
            {...{ kind: "contact", layout, asked, start: undefined, add: undefined }}
            ask={(change) => ask((before) => ({ ...before, ...change }))}
            arrange={() => {}}
            leave={() => {}}
          />
        </div>
        <Dialog.Root open={isAdding}>
          <Dialog.Portal>
            <AddRecord
              {...{ kind: "contact", company: undefined, finalFocus: () => false }}
              added={(id) => void opened.push(id)}
              close={() => {}}
            />
          </Dialog.Portal>
        </Dialog.Root>
      </RecordsProvider>
    );
  }
  const cache = new QueryClient();
  const drawn = (canEdit: boolean) => (
    <QueryClientProvider client={cache}>
      <AskBeforeLeaving />
      <Page canEdit={canEdit} />
    </QueryClientProvider>
  );
  await page.viewport(1200, 700);
  const { rerender } = await render(drawn(true));
  if (!isAdding) {
    await expect.element(page.getByText("3 contacts")).toBeVisible();
    (page.getByRole("grid").element() as HTMLElement).focus();
  }
  const say = { now, sent, opened, records, saves: () => saves };
  return { ...say, may: (canEdit: boolean) => rerender(drawn(canEdit)) };
}
const selected = page.getByText(/ selected$/);

it("selects no row of the last search while the next one is read", async () => {
  const p = await open();
  await page.getByRole("button", { name: "Search contacts" }).click();
  await page.getByRole("searchbox").or(page.getByRole("textbox")).fill("Cy");
  await expect.poll(() => p.now.letGo.length).toBe(1);
  // The rows of before are still there.
  await expect.element(page.getByText("Ada")).toBeVisible();
  (page.getByRole("grid").element() as HTMLElement).focus();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  await userEvent.keyboard("{ArrowDown}x");
  expect(page.getByText("3 selected").query()).toBeNull();
  p.now.letGo.forEach((go) => go());
  await expect.element(page.getByText("1 contact", { exact: true })).toBeVisible();
  // Whoever asked for all of them gets those that they see then.
  await expect.element(selected).toHaveTextContent("1 selected");
});

it("goes to a row only for the search that Enter was pressed in", async () => {
  const p = await open();
  const field = page.getByRole("searchbox");
  const find = async (text: string, name: string) => {
    await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
    await expect.element(field).toHaveFocus();
    await userEvent.keyboard(`{ControlOrMeta>}a{/ControlOrMeta}${text}`);
    const before = p.now.letGo.length;
    await expect.poll(() => p.now.letGo.length).toBe(before + 1);
    p.now.letGo.at(-1)!();
    await expect.element(page.getByText("1 contact", { exact: true })).toBeVisible();
    await expect.element(page.getByText(name)).toBeVisible();
    await expect.element(field).toHaveFocus();
  };
  await find("Bea", "Bea");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("grid")).toHaveFocus();
  await find("Cy", "Cy");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("grid")).toHaveFocus();
  // An open cell lets the keyboard go as well.
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: "Contact" })).toHaveFocus();
  await find("Ada", "Ada");
  expect(p.saves()).toBe(0);
});

it("clears the selected rows with the first letter of another search", async () => {
  const p = await open();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  await expect.element(selected).toHaveTextContent("3 selected");
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}C");
  // Nobody was asked for the other rows yet.
  expect(p.now.letGo).toEqual([]);
  expect(selected.query()).toBeNull();
  // And until they are there, those of the last search cannot be selected.
  (page.getByRole("grid").element() as HTMLElement).focus();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  expect(selected.query()).toBeNull();
});

it("offers nothing to do with the selected rows to whoever only reads by now", async () => {
  const p = await open();
  await userEvent.keyboard("{ArrowDown}x");
  await expect.element(selected).toHaveTextContent("1 selected");
  await p.may(false);
  await expect.element(selected).not.toBeInTheDocument();
  expect(page.getByRole("button", { name: "Delete" }).query()).toBeNull();
});

it("shows what was not saved also where the table has no place for it", async () => {
  const p = await open({ layout: only("name", "location") });
  const refused = async (id: string, column: string) => {
    p.records.set({ kind: "contact", id, column }, "half typed");
    await expect.poll(() => p.records.needing().length).toBeGreaterThan(0);
  };
  await refused("id-1", "main_email");
  const strip = page.getByRole("region", { name: "Not saved" });
  const said = "Bea, email: half typedThis is not an email address.Discard";
  await expect.poll(() => strip.query()?.textContent).toContain(said);
  await strip.getByRole("button", { name: "Discard" }).click();
  await expect.element(strip).not.toBeInTheDocument();
  // On a phone every button leads to the page of the record, which has no line for this one.
  await page.viewport(500, 700);
  await refused("id-1", "main_email");
  await expect.poll(() => strip.query()?.textContent).toContain(said);
  await refused("id-1", "location");
  await page.getByRole("button", { name: "Bea, location" }).click();
  expect(p.opened).toEqual(["id-1"]);
  for (const button of strip.getByRole("button", { name: "Discard" }).elements())
    (button as HTMLElement).click();
  p.records.useSaved({ kind: "contact", id: "id-1", column: "location" });
  await page.viewport(1200, 700);
  // Where the table has it, that is where it leads.
  await refused("id-2", "location");
  await page.getByRole("button", { name: "Cy, location" }).click();
  await expect
    .element(page.getByRole("grid"))
    .toHaveAttribute("aria-activedescendant", "cell-id-2-location");
});

it("says that the rows are old when it could not read them again", async () => {
  const p = await open();
  p.now.isOffline = true;
  void p.records.list({ kind: "contact" }).renew();
  await expect.element(page.getByText(/^Could not update this list/)).toBeVisible();
  p.now.isOffline = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.element(page.getByText(/^Could not update this list/)).not.toBeInTheDocument();
});

it("adds nobody before it could ask who is there already", async () => {
  const p = await open({ isAdding: true });
  p.now.similar = undefined;
  await page.getByLabelText("Name or email address").fill("Ada Holm");
  await page.getByLabelText("Job title").fill("CEO");
  await userEvent.keyboard("{Enter}");
  const said = "Could not check whether this contact is here. Try again.";
  await expect.element(page.getByText(said)).toBeVisible();
  expect(page.getByText("A job title needs a company.").query()).toBeNull();
  expect(p.sent).toEqual([]);
  p.now.similar = { similar: [], links_to: null };
  await page.getByLabelText("Job title").fill("");
  const isAsked = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(isAsked()).toBe(true);
  // Both names together are longer than one can be.
  const name = { id: "x", kind: "contact", field: "name", reason: "invalid" };
  p.now.added = { problem: "invalid", problems: [name] } as unknown as Added;
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("This name is too long.")).toBeVisible();
  await expect.element(page.getByLabelText("Name or email address")).toHaveFocus();
  // An empty window is nothing to lose.
  await page.getByLabelText("Name or email address").fill("");
  expect(isAsked()).toBe(false);
});
