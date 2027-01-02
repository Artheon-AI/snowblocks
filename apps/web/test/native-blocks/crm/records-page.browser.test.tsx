import { Dialog } from "@base-ui/react/dialog";
import { useState, type ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { windows } from "@/features/native-blocks/crm/forms";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import type { TableLayout } from "@/features/records/table/layout";
import type { Spot } from "@/features/records/way-back";
import { AskBeforeLeaving } from "@/sync/losing";
import { createRecords } from "@/sync/records/records";
import type { Added, Field, SimilarTo } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "./in-crm";
import { jobTitle } from "../../records/job-title";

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
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("status", "Status"), type: "choice", options: [] },
];
const people = ["Ada", "Bea", "Cy"].map((name, at) => ({
  ...{ kind: "contact", id: `id-${String(at)}`, version: 1, name, first_name: name },
}));
const columns = (...names: string[]): TableLayout => ({
  columns: names.map((name) => ({ name, width: 200 })),
});
type Asked = ComponentProps<typeof RecordsPage>["asked"];

/** All contacts, or the window for a new one, on a server that does what `now` says. */
async function open({
  layout = columns("name", "main_email"),
  isAdding = false,
  /** The search leaves out the other rows. */
  only = true,
} = {}) {
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const now = {
    isOffline: false,
    /** An answer to a search waits until somebody lets it go. */
    letGo: [] as (() => void)[],
    similar: { similar: [], links_to: null } as SimilarTo | undefined,
    added: undefined as Added | undefined,
    /** So much is not known to be saved, as logging out and the other workspaces say it. */
    unsaved: 0,
  };
  const sent: object[] = [];
  const added: typeof people = [];
  let saves = 0;
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        history: nothing,
        move: nothing,
        undo: nothing,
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
      // Every one of them has an "a" in its address, and Ada has one in her name as well.
      board: () => Promise.resolve(undefined),
      column: () => Promise.resolve(undefined),
      hits: ({ search }) => {
        const hits =
          search === "a"
            ? [
                { id: "id-0", fields: [0, 1] },
                { id: "id-1", fields: [1] },
              ]
            : [];
        const count = hits.length && 3;
        return Promise.resolve({ ...point, depends_on: ["contact"], next: null, count, hits });
      },
      async list({ search }) {
        if (now.isOffline) return undefined;
        if (search) await new Promise<void>((go) => now.letGo.push(go));
        const found = people.filter(({ name }) => name.includes(search ?? ""));
        const answer = { ...point, ...nobody, depends_on: ["contact"], next: null };
        return { ...answer, count: found.length, records: found };
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, ...nobody },
          records: [...people, ...added].filter((p) => ids.includes(p.id)),
        }),
      save: () => (saves++, Promise.resolve({ problem: "invalid" })),
      fields: () => Promise.resolve(fields),
      similar: () => Promise.resolve(now.similar),
      add: (_, all) => {
        sent.push(...all);
        for (const { id } of all)
          added.push({
            ...{ kind: "contact", id, version: 1 },
            name: "Dina Moe",
            first_name: "Dina",
          });
        return Promise.resolve(now.added);
      },
    },
    { restored: () => {}, unsaved: (count) => (now.unsaved = count) },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const opened: Opened[] = [];
  let spot: Spot | undefined;
  function Page({ canEdit, isAway = false }: { canEdit: boolean; isAway?: boolean }) {
    const [asked, ask] = useState<Asked>({ filters: [], search: "", only });
    return (
      <InCrm {...{ records, canEdit, opened }}>
        <AskBeforeLeaving />
        <div className="flex h-96 w-200 flex-col">
          {!isAway && (
            <RecordsPage
              {...{ kind: "contact", layout, asked, start: spot, opened: undefined }}
              closePeek={undefined}
              trash={() => {}}
              showView={() => {}}
              ask={(change) => ask((before) => ({ ...before, ...change }))}
              arrange={() => {}}
              leave={(now) => (spot = now)}
            />
          )}
        </div>
        <Dialog.Root open={isAdding}>
          <Dialog.Portal>
            <windows.contact
              known={undefined}
              finalFocus={() => false}
              show={() => {}}
              toAll={() => {}}
              close={() => {}}
            />
          </Dialog.Portal>
        </Dialog.Root>
      </InCrm>
    );
  }
  const drawn = (canEdit: boolean, isAway = false, workspace = "north") => (
    <Page key={workspace} {...{ canEdit, isAway }} />
  );
  await page.viewport(1200, 700);
  const { rerender } = await render(drawn(true));
  if (!isAdding) {
    await counts(3);
    (page.getByRole("grid").element() as HTMLElement).focus();
  }
  const say = { now, sent, opened, records, saves: () => saves };
  return {
    ...say,
    may: (canEdit: boolean) => rerender(drawn(canEdit)),
    /** They look at another page, or at this one again. */
    goes: (isAway: boolean) => rerender(drawn(true, isAway)),
    /** They were in another workspace, and nothing of the page is left. */
    returns: () => rerender(drawn(true, false, "again")),
  };
}
const selected = page.getByText(/ selected$/);
/** The line below the table says so many. */
const counts = (many: number) =>
  expect.element(page.getByText(new RegExp(`^Count\\s*${String(many)}$`))).toBeVisible();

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
  await counts(1);
  // Whoever asked for all of them gets those that they see then.
  await expect.element(selected).toHaveTextContent("1 selected");
});

it("keeps a column that somebody arranged when it had another name", async () => {
  await open({ layout: columns("name", "companies#", "location", "nothing") });
  expect(
    page
      .getByRole("columnheader")
      .elements()
      .map((one) => one.textContent),
  ).toEqual(["", "Contact", "Job title", "Location"]);
});

it("changes nothing in a row that makes way for others", async () => {
  const p = await open({ layout: columns("name", "location") });
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{ArrowUp}{ArrowRight}");
  await expect
    .element(page.getByRole("grid"))
    .toHaveAttribute("aria-activedescendant", "cell-id-0-location");
  await page.getByRole("button", { name: "Search contacts" }).click();
  await page.getByRole("searchbox").or(page.getByRole("textbox")).fill("Cy");
  await expect.poll(() => p.now.letGo.length).toBe(1);
  (page.getByRole("grid").element() as HTMLElement).focus();
  await userEvent.keyboard("Oslo");
  expect(p.records.cell({ kind: "contact", id: "id-0", column: "location" }).text).toBe("");
  await userEvent.keyboard("{ArrowLeft}{Enter}");
  expect(p.opened).toEqual([]);
});

it("goes from one cell that says it to the next, and on into the table", async () => {
  await open({ only: false });
  const grid = page.getByRole("grid");
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
  const field = page.getByRole("searchbox");
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard("a");
  const search = page.getByRole("search");
  const says = (text: string) =>
    expect.poll(() => search.getByRole("status").query()?.textContent).toBe(text);
  const isAt = (cell: string) =>
    expect.element(grid).toHaveAttribute("aria-activedescendant", `cell-${cell}`);
  await says("1 of 3");
  await isAt("id-0-name");
  await userEvent.keyboard("{Enter}");
  await says("2 of 3");
  await isAt("id-0-main_email");
  await userEvent.keyboard("{Enter}{Enter}");
  await says("1 of 3");
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await says("3 of 3");
  await isAt("id-1-main_email");
  await expect.element(field).toHaveFocus();
  // Every row is still there.
  await counts(3);
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(grid).toHaveFocus();
  await isAt("id-1-main_email");
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}zz");
  await says("Nothing");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
});

it("clears the selected rows with the first letter of another search", async () => {
  const p = await open();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  await expect.element(selected).toHaveTextContent("3 selected");
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
  await expect.element(page.getByRole("searchbox")).toHaveFocus();
  // Typed from within the page, so that no timer can run before the next lines.
  document.execCommand("insertText", false, "C");
  await Promise.resolve();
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
  const p = await open({ layout: columns("name", "location") });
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
  expect(p.opened).toEqual([{ place: "record-contact-id-1" }]);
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
  // Not before the click, since the list also tries by itself and then takes the button away.
  const answer = () => (p.now.isOffline = false);
  document.addEventListener("click", answer, { capture: true, once: true });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.element(page.getByText(/^Could not update this list/)).not.toBeInTheDocument();
});

it("keeps what somebody typed under the table while they are on another page", async () => {
  const p = await open();
  const line = page.getByRole("textbox", { name: "New contact" });
  const start = page.getByRole("grid").getByRole("button", { name: "New contact" });
  await start.click();
  await userEvent.keyboard("Dina Moe{Enter}Eli");
  // Nobody answers.
  await expect.element(page.getByText(/^Could not confirm/)).toBeVisible();
  await p.goes(true);
  await expect.element(line).not.toBeInTheDocument();
  await p.goes(false);
  await expect.element(line).toHaveValue("Eli");
  const name = { id: "x", kind: "contact", field: "name", reason: "invalid" };
  p.now.added = { problem: "invalid", problems: [name] } as unknown as Added;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("This name is too long.")).toBeVisible();
  // They change it once the line is free.
  expect(page.getByRole("button", { name: "Edit" }).query()).toBeNull();
  await line.fill("");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect.element(line).toHaveValue("Dina Moe");
  expect(p.sent).toHaveLength(2);
  expect(p.sent[0]).toEqual(p.sent[1]);
});

it("keeps a line under the table over another workspace, and counts it as not saved", async () => {
  const p = await open();
  await page.getByRole("grid").getByRole("button", { name: "New contact" }).click();
  await userEvent.keyboard("Dina Moe{Enter}Eli");
  await expect.element(page.getByText(/^Could not confirm/)).toBeVisible();
  expect(p.now.unsaved).toBe(2);
  await p.returns();
  const line = page.getByRole("textbox", { name: "New contact" });
  await expect.element(line).toHaveValue("Eli");
  await expect.element(page.getByText(/^Could not confirm/)).toBeVisible();
  await line.fill("");
  await page.getByRole("button", { name: "Leave out Dina Moe" }).click();
  expect(p.now.unsaved).toBe(0);
});

it("comes back to the cell of the person and not to the one that the search found", async () => {
  const p = await open({ only: false });
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}a");
  const grid = page.getByRole("grid");
  await expect.element(grid).toHaveAttribute("aria-activedescendant", "cell-id-0-name");
  await userEvent.click(document.getElementById("cell-id-2-main_email")!);
  await expect.element(grid).toHaveAttribute("aria-activedescendant", "cell-id-2-main_email");
  await p.goes(true);
  await expect.element(grid).not.toBeInTheDocument();
  await p.goes(false);
  await expect.element(page.getByRole("search").getByText("1 of 3")).toBeVisible();
  await expect.element(grid).toHaveAttribute("aria-activedescendant", "cell-id-2-main_email");
});

it("says that somebody was added whom the table does not show", async () => {
  const p = await open();
  p.now.added = { revision: 2, mark: "two", also: [] } as unknown as Added;
  await page.getByRole("grid").getByRole("button", { name: "New contact" }).click();
  await userEvent.keyboard("Dina Moe{Enter}");
  await expect.element(page.getByText(/ is added$/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Undo" })).toBeVisible();
});

it("brings back only whoever fits what stands there now", async () => {
  const p = await open({ isAdding: true });
  const twin = { kind: "contact", id: "old", name: "Ada Holm", because: ["name"] };
  const trashed = { ...twin, trashed_at: "2026-01-05T10:00:00Z" };
  p.now.similar = { similar: [{ records: [trashed] }], links_to: null } as unknown as SimilarTo;
  await page.getByLabelText("Name or email address").fill("Ada Holm");
  const back = page.getByRole("button", { name: "Bring back Ada Holm" });
  await expect.element(back).toBeEnabled();
  p.now.similar = undefined;
  await page.getByLabelText("Name or email address").fill("Ada Lind");
  await expect.element(back).toHaveAttribute("aria-disabled", "true");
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
