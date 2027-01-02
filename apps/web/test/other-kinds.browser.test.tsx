import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds, recordKinds } from "@/features/native-blocks/crm/kinds";
import { Activity } from "@/features/records/activity";
import { FieldLine, PartLine } from "@/features/records/field-line";
import { RecordMark } from "@/features/records/record-mark";
import { RecordsProvider } from "@/features/records/source";
import { StayedValue } from "@/features/records/stayed";
import { FieldIcon } from "@/features/records/table/field-list";
import { createRecords } from "@/sync/records/records";
import type { Change, EditField, Field, FieldPart, RecordData, Stayed } from "@/sync/records/types";
import "@/styles/globals.css";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const option = (id: string, name: string) => ({ id, name, colour: "blue" as const });
const role: FieldPart = {
  ...{ ...about("contacts.role", "Role"), called: "role", type: "choice" },
  options: [option("b", "Buyer"), option("u", "User")],
  ...{ add: "Add a role", reads: "{part} for {record}" },
};
const share: FieldPart = {
  ...{ ...about("company.share", "Share"), called: "share", type: "number", whole: true },
  ...{ add: "Add a share", reads: "{part} for {record}" },
};
/** A kind that the product does not have: one company, and people with a role in an order. */
const fields: Field[] = [
  { ...about("company", "Company"), type: "link", kind: "company", parts: [share] },
  {
    ...{ ...about("contacts", "Contacts"), type: "link", kind: "contact" },
    ...{ most: 20, ordered: true, parts: [role] },
  },
];
const others = [
  { kind: "company", id: "berg", version: 1, name: "Berg" },
  { kind: "contact", id: "ada", version: 1, name: "Ada Holm" },
  { kind: "contact", id: "bea", version: 1, name: "Bea Lind" },
] as RecordData[];
const ada = { id: "ada", place: 1, role: "b" };
const made = { person: { name: "Nora Berg", username: "nora" }, in_force: true, count: 1 };
const entries = [
  [["contacts", ada, { ...ada, role: "u" }]],
  [["contacts", null, { id: "bea", place: 2, role: "u" }]],
  [["company", { id: "berg", share: 40 }, { id: "berg" }]],
].map((all, at) => ({
  ...{ ...made, id: String(at), revision: 9 - at, entry: "change", what: "edited" },
  ...{ kind: "deal", record_id: "one", at: new Date(Date.now() - at * 864e5).toISOString() },
  fields: all.map(([field, before, after]) => ({ field, before, after })),
})) as unknown as Change[];

async function open(own: object) {
  const deal = { kind: "deal", id: "one", version: 1, name: "Fjord pilot", ...own } as RecordData;
  const sent: EditField[][] = [];
  const nothing = () => Promise.resolve(undefined);
  const point = { revision: 9, mark: "one", linked: others, people: [], depends_on: [] };
  const records = createRecords(
    [{ name: "deal", links: ["company", "contacts"] }, ...kinds],
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        add: nothing,
        move: nothing,
      },
      ...{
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
      list: ({ kind }) => {
        const all = others.filter((one) => one.kind === kind);
        return Promise.resolve({ ...point, count: all.length, records: all, next: null });
      },
      read: (ids) =>
        Promise.resolve({
          ...point,
          records: [deal, ...others].filter(({ id }) => ids.includes(id)),
        }),
      save: (_, __, ___, edits) => {
        sent.push(edits);
        return nothing();
      },
      history: () => Promise.resolve({ ...point, entries, linked: others, people: [] }),
      fields: (kind) => Promise.resolve(kind === "deal" ? fields : []),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await records.learn("deal");
  records.show(["one", "berg", "ada", "bea"]);
  await expect.poll(() => records.get("one") && records.get("bea")).toBeDefined();
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  const at = (column: string) => ({ kind: "deal", id: "one", column });
  const stayed = { kind: "deal", id: "one", field: "contacts", because: "changed" } as const;
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider
        {...{ people, records, canEdit: true, open: () => {}, beside: () => {} }}
        kinds={{
          ...recordKinds,
          deal: { many: "Deals", icon: Handshake, shape: "rounded-md", isSign: true },
        }}
      >
        <Toast.Provider>
          <div data-testid="marks">
            <RecordMark kind="deal" name="Fjord pilot" />
            <RecordMark kind="contact" name="Ada Holm" />
            <FieldIcon is={{ type: "link", kind: "deal" } as Field} />
          </div>
          <dl className="w-80">
            <PartLine at={at("company.share")} />
            <FieldLine at={at("company")} />
            <PartLine at={at("contacts.role")} />
            <FieldLine at={at("contacts")} />
          </dl>
          <p data-testid="stayed">
            <StayedValue
              one={{ ...stayed, now: ada, want: { ...ada, role: "u" } } as unknown as Stayed}
            />
          </p>
          <Activity about={{ kind: "deal", id: "one" }} empty="Nothing yet." />
        </Toast.Provider>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  return { records, sent };
}
const change = (name: string) => page.getByRole("button", { name: `Change ${name}`, exact: true });

it("shows and changes what the links of another kind say, with words that nobody wrote for it", async () => {
  const p = await open({
    company: { id: "berg", share: 40 },
    contacts: [ada, { id: "bea", place: 2 }],
  });
  const said = () => [...document.querySelectorAll("dl dd")].map((dd) => dd.textContent);
  // People choose contacts together, so they stand on one line.
  await expect.poll(said).toEqual(["40", "BBerg", "Buyer", "AAda Holm+1"]);
  await change("role").click();
  await userEvent.keyboard("us{Enter}");
  expect(p.sent.at(-1)).toEqual([{ field: "contacts", saw: ada, want: { ...ada, role: "u" } }]);
});

it("tells the history of another kind, and what an undo left there", async () => {
  await open({ company: { id: "berg", share: 40 }, contacts: [ada] });
  await expect
    .poll(() =>
      [...document.querySelectorAll('[aria-label="Activity"] p')].map((one) => one.textContent),
    )
    .toEqual([
      "Nora Berg changed the role for Ada Holm from Buyer to User",
      "Nora Berg added the contact Bea Lind as User",
      "Nora Berg cleared the share for Berg, which was 40",
    ]);
  expect(page.getByTestId("stayed").element().textContent).toContain(
    "The role of Fjord pilot for Ada Holm stayed Buyer. The undo wanted User.",
  );
});

it("says what a part needs, and draws the sign that the kind has", async () => {
  await open({ contacts: [] });
  await expect.element(page.getByText("Needs a company")).toBeVisible();
  await expect.element(page.getByText("Needs a contact")).toBeVisible();
  const [deal, contact, icon] = page.getByTestId("marks").element().children;
  expect(deal!.querySelector("svg.lucide-handshake")).not.toBeNull();
  expect([deal!.textContent, contact!.textContent]).toEqual(["", "A"]);
  expect(icon!.classList).toContain("lucide-handshake");
});
