import { useState, type ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import { hasWindow } from "@/lib/keys";
import { createRecords } from "@/sync/records/records";
import type { Field, Query } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "./in-crm";

const about = (field: string, name: string) => ({ field, name, needed: false, made: false });
const option = (id: string, name: string) => ({ id, name, colour: "blue" as const });
const fields: Field[] = [
  {
    ...{ ...about("first_name", "First name"), type: "text", longest: 200, lines: false },
    operators: ["contains", "empty", "filled"],
  },
  {
    ...{ ...about("status", "Status"), type: "choice", needed: true },
    options: [
      option("p", "Prospect"),
      option("c", "Customer"),
      { ...option("f", "Former"), removed: true },
    ],
    operators: ["is", "is_not"],
  },
  {
    ...{ ...about("own.renewal", "Renewal"), type: "date" },
    operators: [
      ...(["before", "after", "in_last", "more_than_ago", "during", "in_next"] as const),
      ...(["more_than_away", "empty", "filled"] as const),
    ],
  },
];
const point = { revision: 1, mark: "one" };
const nothing = () => Promise.resolve(undefined);

/** Ada in the table of contacts, and what the server was asked for last. */
async function open() {
  let where: Query["where"];
  let any: Query["any"];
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
      ...{
        hits: nothing,
        board: nothing,
        column: nothing,
        read: nothing,
        save: nothing,
        add: nothing,
        similar: nothing,
      },
      list: (query) => {
        if (query.kind === "contact") ({ where, any } = query);
        const ada = { kind: "contact", id: "ada", version: 1, name: "Ada", first_name: "Ada" };
        return Promise.resolve({
          ...{ ...point, depends_on: [], linked: [], people: [], next: null },
          ...{ count: 1, records: [{ ...ada, status: "p" }] },
        });
      },
      fields: () => Promise.resolve(fields),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const opened: Opened[] = [];
  type Asked = ComponentProps<typeof RecordsPage>["asked"];
  function Page() {
    const [asked, ask] = useState<Asked>({ filters: [], search: "", only: false });
    return (
      <InCrm {...{ records, opened }}>
        {/* As in the app, whose keys go on while the rows are read again. */}
        <div id="sheet" className="flex h-150 w-250 flex-col">
          <RecordsPage
            {...{ kind: "contact", asked, start: undefined, opened: undefined }}
            layout={{ columns: [{ name: "name", width: 200 }] }}
            closePeek={undefined}
            trash={() => {}}
            showView={() => {}}
            ask={(change) => ask((before) => ({ ...before, ...change }))}
            arrange={() => {}}
            leave={() => {}}
          />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1200, 700);
  await render(<Page />);
  await expect.element(name).toBeVisible();
  (page.getByRole("grid").element() as HTMLElement).focus();
  return {
    opened,
    asks: (all: Query["where"], one?: Query["any"]) =>
      expect.poll(() => ({ where, any })).toEqual({ where: all, any: one }),
  };
}
const name = page.getByRole("button", { name: "Ada", exact: true });
const button = page.getByRole("button", { name: "Filter", exact: true });
const part = (name: string) => page.getByRole("button", { name, exact: true });
const chips = (...said: string[]) =>
  expect
    .poll(() =>
      [...document.querySelectorAll("[data-chip]")].map((chip) => chip.getAttribute("aria-label")),
    )
    .toEqual(said);
/** Opens the fields, chooses this one, and waits until it asks for the value. */
async function filterBy(field: string) {
  // A key of the page does nothing while a window closes.
  await expect.poll(() => hasWindow()).toBe(false);
  await userEvent.keyboard("/");
  await expect.element(page.getByRole("combobox", { name: "Filter by" })).toHaveFocus();
  await userEvent.keyboard(`${field}{Enter}`);
  await expect
    .element(page.getByRole("dialog", { name: `Filter by ${field}` }).getByRole("combobox"))
    .toHaveFocus();
}

it("filters by the keys alone, with days as somebody types them", async () => {
  const p = await open();
  await filterBy("status");
  await userEvent.keyboard("cu{Enter}{Escape}");
  await chips("Status is Customer");
  await filterBy("renewal");
  await userEvent.keyboard("45{Enter}");
  await chips("Status is Customer", "Renewal is in the next 45 days");
  await p.asks([
    { field: "status", is: "is", value: "c" },
    { field: "own.renewal", is: "in_next", value: 45 },
  ]);
  await expect.element(part("Value: 45 days")).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}");
  await expect.element(part("Value: Customer")).toHaveFocus();
  await userEvent.keyboard("{Backspace}");
  await chips("Renewal is in the next 45 days");
  await expect.element(part("Value: 45 days")).toHaveFocus();
  await userEvent.keyboard("{Delete}");
  await chips();
  await expect.element(button).toHaveFocus();
});

it("goes on with the old question until the next one has a value", async () => {
  const p = await open();
  await filterBy("renewal");
  await userEvent.keyboard("{Enter}");
  await chips("Renewal is this month");
  const old = [{ field: "own.renewal", is: "during", value: "this month" }] as const;
  await p.asks([...old]);
  await part("Condition: is").click();
  await page.getByRole("menuitemradio", { name: "is in the next" }).click();
  await chips("Renewal is in the next …");
  await p.asks([...old]);
  await userEvent.keyboard("{Escape}");
  await chips("Renewal is this month");
  await expect.element(part("Condition: is")).toHaveFocus();
  // Another field that needs a value is the same.
  await part("Field: Renewal").click();
  await page.getByRole("option", { name: "Status" }).click();
  await chips("Status is …");
  await p.asks([...old]);
  await page.getByRole("option", { name: "Prospect" }).click();
  await userEvent.keyboard("{Escape}");
  await chips("Status is Prospect");
  await p.asks([{ field: "status", is: "is", value: "p" }]);
});

it("keeps no filter that asks for nothing", async () => {
  await open();
  await filterBy("status");
  await userEvent.keyboard("{Enter}{Escape}");
  await filterBy("renewal");
  await userEvent.keyboard("{Escape}");
  await chips("Status is Prospect");
  // Beside the button nobody removes the other one by mistake.
  await expect.element(button).toHaveFocus();
  await part("Value: Prospect").click();
  await page.getByRole("option", { name: "Prospect" }).click();
  await chips("Status is …");
  await userEvent.keyboard("{Escape}");
  await chips();
  await expect.element(button).toHaveFocus();
});

it("offers nothing that the team removed", async () => {
  await open();
  await filterBy("status");
  await expect.element(page.getByRole("option", { name: "Customer" })).toBeVisible();
  expect(page.getByRole("option", { name: "Former" }).query()).toBeNull();
});

it("only closes a list with a press outside of it", async () => {
  const p = await open();
  await filterBy("renewal");
  await userEvent.keyboard("{Enter}");
  await part("Value: this month").click();
  const list = page.getByRole("dialog", { name: "Filter by renewal" });
  await expect.element(list).toBeVisible();
  await name.click();
  await expect.element(list).not.toBeInTheDocument();
  await expect.element(part("Value: this month")).toHaveFocus();
  expect(p.opened).toEqual([]);
  await name.click();
  expect(p.opened).toHaveLength(1);
});

it("asks for any of the filters once somebody changes and to or", async () => {
  const p = await open();
  await filterBy("status");
  await userEvent.keyboard("cu{Enter}{Escape}");
  const status = { field: "status", is: "is", value: "c" } as const;
  // One alone has nothing to be joined with.
  expect(page.getByRole("button", { name: /^(And|Or):/ }).query()).toBeNull();
  await filterBy("renewal");
  await userEvent.keyboard("45{Enter}");
  const renewal = { field: "own.renewal", is: "in_next", value: 45 } as const;
  await page.getByRole("button", { name: /^And:/ }).click();
  await p.asks(undefined, [status, renewal]);
  await page.getByRole("button", { name: /^Or:/ }).click();
  // The page has the answer to this question already, so it need not ask again.
  await expect.element(page.getByRole("button", { name: /^And:/ })).toBeVisible();
});
