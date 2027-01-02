import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Details } from "@/features/native-blocks/crm/details";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import { FieldsSettings } from "@/features/native-blocks/crm/settings/fields";
import { createRecords } from "@/sync/records/records";
import type { Entry, Field, FieldChange, News, RecordData, Requests } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import "@/styles/globals.css";
import { own } from "../../own-fields";
import { InCrm } from "./in-crm";

const name = {
  ...{ field: "name", name: "Name", needed: true, made: false, operators: [] },
  ...{ type: "text", longest: 200, lines: false },
} as unknown as Field;
const location = { ...name, field: "location", name: "Location", needed: false } as Field;
const tier = { ...own("text", "Tier"), field: "own.tier", id: "tier" } as Field;
const jonas = { name: "Jonas Weber", username: "jonas" };

/** A server with one company, which has a value in a field of the team. */
async function open(what: "table" | "record" | "settings", { canEdit = true, views = [""] } = {}) {
  let revision = 1;
  let where: "there" | "trash" | "gone" = "there";
  const now = { records: 1, value: "Gold" };
  const entries: Entry[] = [];
  const sent: FieldChange[] = [];
  const fields = () => (where === "there" ? [name, location, tier] : [name, location]);
  const point = () => ({ revision, mark: `at ${String(revision)}` });
  const around = () => ({ ...point(), linked: [], people: [] });
  function put(to: typeof where) {
    revision++;
    where = to;
    const did = to === "there" ? "restored" : to === "gone" ? "erased" : "removed";
    entries.unshift({
      ...{ entry: "save", id: `change-${String(revision)}`, revision, at: "", source: "browser" },
      ...{ person: jonas, agent: null, count: 0, records: [] },
      shape: {
        fields: [{ id: "tier", key: tier.field, kind: "company", name: "Tier", what: did }],
      },
    } as unknown as Entry);
  }
  const acme = () =>
    ({
      ...{ kind: "company", id: "acme", name: "Acme", location: "Oslo", version: 1 },
      ...(where === "there" && { [tier.field]: now.value }),
    }) as RecordData;
  const requests = new Proxy(
    {
      fields: (kind) => Promise.resolve(kind === "company" ? fields() : [name]),
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 1, filled: { [tier.field]: 1 } }),
      list: () =>
        Promise.resolve({
          ...{ ...around(), records: [acme()], next: null, count: 1, depends_on: ["company"] },
        }),
      read: () => Promise.resolve({ ...around(), records: [acme()] }),
      history: () => Promise.resolve({ ...around(), entries, next: null }),
      save(_, _kind, _id, [edit]) {
        now.value = edit!.want as string;
        revision++;
        return Promise.resolve({ version: 2, ...point() });
      },
      undo(undo) {
        const stayed = { kind: "field", id: "tier", field: "removed", because: "erased" };
        return Promise.resolve({
          ...{ undo, changes: 1, records: 0, left: 0, ...around() },
          ...{ stayed: [stayed], stayed_count: 1 },
        } as never);
      },
      field(_, change) {
        sent.push(change);
        const does = "remove" in change ? "there" : "trash";
        if (where !== does) return Promise.resolve({ problem: "field_unknown" });
        if ("remove" in change && change.remove.count !== now.records)
          return Promise.resolve({
            ...{ problem: "field_used", records: now.records },
            views: views.filter(Boolean),
          });
        put(does === "there" ? "trash" : "there");
        return Promise.resolve({ field: tier.field, name: "Tier", ...point() });
      },
    } as Partial<Requests>,
    { get: (its, of) => its[of as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await Promise.all(["company", "contact", "deal"].map(records.learn));
  records.show(["acme"]);
  await expect.poll(() => records.seen("acme")).toBeTruthy();
  let may: (can: boolean) => void = () => {};
  const shown = { columns: ["name", tier.field].map((name) => ({ name, width: 200 })) };
  function Record() {
    const { fields } = useFields(records, "company");
    return fields && <Details kind="company" id="acme" fields={fields} />;
  }
  function App() {
    const [can, setCan] = useState(canEdit);
    may = setCan;
    return (
      <InCrm {...{ records }} canEdit={can} place="crm-companies">
        {what === "settings" && <FieldsSettings locked={!can} />}
        {what === "record" && <Record />}
        {what === "table" && (
          <div className="flex h-150 w-250 flex-col">
            <RecordsPage
              {...{ kind: "company", layout: shown }}
              asked={{ search: "", only: false, filters: [] }}
              {...{ arrange: () => {}, ask: () => {}, leave: () => {}, trash: () => {} }}
              {...{ start: undefined, opened: undefined, closePeek: undefined, showView() {} }}
            />
          </div>
        )}
      </InCrm>
    );
  }
  await page.viewport(1100, 800);
  await render(<App />);
  return {
    ...{ sent, now, records },
    may: (can: boolean) => may(can),
    /** Jonas does it, and the page hears of it. */
    async jonas(to: typeof where) {
      put(to);
      const none = { changed: [], many: [], runs: undefined, options: true };
      records.hear(records.point()!, { ...point(), known: true, ...none } as unknown as News);
      await expect
        .poll(() => !!records.column({ kind: "company", column: tier.field }))
        .toBe(to === "there");
    },
  };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });
const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
const heading = page.getByRole("columnheader", { name: /^Tier/ });
const question = page.getByRole("alertdialog", { name: "Delete the field Tier?" });
const reason = page.getByText("Jonas Weber deleted the field Tier. What you typed is not saved.");

/** Types into the cell of the field, which stays open. */
async function type(into = page.getByText("Gold", { exact: true })) {
  await into.click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}Silver");
  await expect.element(page.getByRole("textbox", { name: /Tier/i })).toHaveValue("Silver");
}

it("names the views that lose a field, and deletes it only with the number that was read", async () => {
  const p = await open("table", { views: ["All companies", "My region"] });
  await heading.getByRole("button").first().click();
  await item("Delete field").click();
  const views = ", and it disappears from 2 views: All companies, My region.";
  await expect
    .element(question.getByText(`Its values on 1 company go with it${views}`))
    .toBeVisible();
  p.now.records = 2;
  await question.getByRole("button", { name: "Delete field" }).click();
  await expect
    .element(question.getByText(`Its values on 2 companies go with it${views}`))
    .toBeVisible();
  const why = "Somebody changed its values meanwhile, so nothing was deleted. Look again.";
  await expect.element(question.getByText(why)).toBeVisible();
  expect(p.records.column({ kind: "company", column: tier.field })).toBeDefined();
  await question.getByRole("button", { name: "Delete field" }).click();
  await expect.element(page.getByText("The field Tier is deleted")).toBeVisible();
  await expect.element(heading).not.toBeInTheDocument();
  expect(p.sent.map((one) => "remove" in one && one.remove.count)).toEqual([undefined, 1, 2]);
});

it("keeps what somebody typed in a cell, and saves it once the field is back", async () => {
  const p = await open("table");
  await type();
  await p.jonas("trash");
  await expect.element(heading).not.toBeInTheDocument();
  await expect.element(reason).toBeVisible();
  await expect.element(page.getByText("Acme, tier: Silver")).toBeVisible();
  await expect.element(button("Copy")).toBeVisible();
  await button("Restore the field").click();
  await expect.element(heading).toBeInTheDocument();
  await expect.element(reason).not.toBeInTheDocument();
  await expect.poll(() => p.now.value).toBe("Silver");
});

it("keeps it on a record, and says it to a Viewer without buttons", async () => {
  const p = await open("record");
  await type(button("Change tier"));
  await p.jonas("trash");
  await expect.element(reason).toBeVisible();
  await expect.element(page.getByText("Silver", { exact: true })).toBeVisible();
  await expect.element(button("Restore the field")).toBeVisible();
  p.may(false);
  await expect.element(button("Restore the field")).not.toBeInTheDocument();
  await expect.element(button("Copy")).not.toBeInTheDocument();
  await expect.element(reason).toBeVisible();
});

it("says that a field is gone for good where somebody wants it back", async () => {
  const p = await open("table");
  await type();
  await p.jonas("trash");
  await p.jonas("gone");
  await button("Restore the field").click();
  await expect.element(page.getByText(/^The field Tier is gone for good\./)).toBeVisible();
  await expect.element(button("Restore the field")).not.toBeInTheDocument();
  await expect.element(button("Copy")).toBeVisible();
  expect(document.body.textContent).not.toContain("own.");
});

it("closes an open menu with a word, and does not act on a field that is gone", async () => {
  const p = await open("table");
  await heading.getByRole("button").first().click();
  await expect.element(item("Delete field")).toBeVisible();
  await p.jonas("trash");
  await expect.element(page.getByText("Jonas Weber deleted the field Tier.")).toBeVisible();
  await expect.element(item("Delete field")).not.toBeInTheDocument();
  expect(p.sent).toEqual([]);
});

it("says in the settings what became of a field while the question is open", async () => {
  const p = await open("settings");
  await button("More for Tier").click();
  await item("Delete…").click();
  await expect.element(question.getByText("Its values on 1 company go with it.")).toBeVisible();
  await p.jonas("trash");
  await expect
    .element(question.getByRole("alert"))
    .toHaveTextContent("Jonas Weber deleted the field Tier.");
  await expect
    .element(question.getByRole("button", { name: "Delete field" }))
    .not.toBeInTheDocument();
  await question.getByRole("button", { name: "Close" }).click();
  await expect.element(page.getByText("Companies have no fields of your own yet.")).toBeVisible();
  expect(p.sent).toHaveLength(1);
});

it("closes an open cell in which nobody typed with a word, and the keyboard stays", async () => {
  const p = await open("table");
  await page.getByText("Gold", { exact: true }).click();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: /Tier/i })).toBeVisible();
  await p.jonas("trash");
  await expect.element(page.getByText("Jonas Weber deleted the field Tier.")).toBeVisible();
  await expect.element(page.getByText("Not saved")).not.toBeInTheDocument();
  await expect.element(page.getByRole("grid")).toHaveFocus();
});

it("says to whoever undoes a deletion that somebody erased the field meanwhile", async () => {
  const p = await open("settings");
  await button("More for Tier").click();
  await item("Delete…").click();
  await question.getByRole("button", { name: "Delete field" }).click();
  await p.jonas("gone");
  await button("Undo").click();
  const said = page.getByText("The field Tier is gone for good. Somebody erased it.");
  await expect.element(said).toBeVisible();
  // It looks for the records that stayed, and a field is none.
  await new Promise((done) => setTimeout(done, 300));
  await expect.element(said).toBeVisible();
});
