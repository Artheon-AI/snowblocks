import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/crm/kinds";
import { RecordPage } from "@/features/crm/record-page";
import { RecordsProvider, type Opening } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { Field, Query, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const fields: Record<string, Field[]> = {
  contact: [
    { ...about("first_name", "First name"), ...line },
    { ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    { ...about("main_company", "Main company"), type: "main", of: "companies" },
    { ...about("emails", "Email addresses"), type: "email", most: 20 },
    { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  ],
  company: [
    { ...about("name", "Name"), ...line },
    { ...about("domains", "Domains"), type: "domain", most: 20 },
  ],
};
type Contact = RecordData & { companies: { id: string; job_title?: string }[] };
const contact = (id: string, name: string, more: object = {}) =>
  ({ kind: "contact", id, version: 1, name, companies: [{ id: "berg" }], ...more }) as Contact;
const few = [
  contact("ada", "Ada Holm", { companies: [{ id: "berg", job_title: "CEO" }] }),
  // They have another main one.
  contact("bo", "Bo Ek", {
    companies: [
      { id: "lind", job_title: "Buyer" },
      { id: "berg", job_title: "Adviser" },
    ],
    main_company: "lind",
  }),
  contact("cleo", "Cleo Dahl", { emails: ["cleo@berg.example"], main_email: "cleo@berg.example" }),
  contact("dan", "Dan Falk"),
];

/** The page of a company with these contacts. */
async function open(
  contacts: Contact[],
  {
    trail,
    canEdit = true,
    answers = true,
  }: { trail?: Query; canEdit?: boolean; answers?: boolean } = {},
) {
  const companies = ["berg", "lind"].map((id) => ({ kind: "company", id, version: 1, name: id }));
  const now = { answers, contacts };
  const point = { revision: 1, mark: "one", depends_on: ["contact"], linked: [], people: [] };
  const asked: Query[] = [];
  const records = createRecords(
    kinds,
    {
      list: (query) => {
        asked.push(query);
        const { contacts: all } = now;
        const next = all.length > 50 ? "50" : null;
        const answer = { ...point, count: all.length, records: all.slice(0, 50), next };
        return Promise.resolve(now.answers ? answer : undefined);
      },
      ids: (_, from) =>
        Promise.resolve({
          ...point,
          ids: now.contacts.slice(Number(from), Number(from) + 1000).map(({ id }) => id),
          next: Number(from) + 1000 < now.contacts.length ? String(Number(from) + 1000) : null,
        }),
      read: (ids) => {
        const found = [...companies, ...now.contacts].filter(({ id }) => ids.includes(id));
        return Promise.resolve({ ...point, records: found });
      },
      save: () => Promise.resolve(undefined),
      history: () => Promise.resolve({ entries: [], linked: [], people: [] }),
      fields: (kind) => Promise.resolve(fields[kind]),
      similar: () => Promise.resolve(undefined),
      add: () => Promise.resolve(undefined),
      ...{ move: () => Promise.resolve(undefined), undo: () => Promise.resolve(undefined) },
      erase: () => Promise.resolve(undefined),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show(["berg"]);
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  const opened: [string, Opening | undefined][] = [];
  let hears: ((id: string) => void) | undefined;
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider
        {...{ people, records, canEdit }}
        open={(_, id, how) => void opened.push([id, how])}
      >
        <div className="flex h-150 w-250 flex-col">
          <RecordPage
            erased={() => {}}
            {...{ kind: "company", id: "berg", trail }}
            add={
              canEdit
                ? (company, added) => {
                    expect(company).toBe("berg");
                    hears = added;
                  }
                : undefined
            }
          />
        </div>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  return {
    ...{ now, asked, opened },
    /** The window saved this one, and the list hears of it later. */
    saves(one: Contact) {
      now.contacts = [...now.contacts, one];
      hears!(one.id);
    },
  };
}
const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const lines = () => [...document.querySelectorAll("li")].map((one) => one.innerText.split("\n"));

it("shows everybody who works at a company with their job title there", async () => {
  await page.viewport(1200, 700);
  // They came here from a contact of the whole list, which this page needs no more.
  const p = await open(few, { trail: { kind: "contact" } });
  // What happened comes first.
  await expect.element(tab("Activity")).toHaveAttribute("aria-selected", "true");
  await expect.element(tab("Contacts")).toHaveTextContent("Contacts4");
  await tab("Contacts").click();
  await expect.poll(lines).toEqual([
    ["A", "Ada Holm", "CEO"],
    ["B", "Bo Ek", "Adviser"],
    ["C", "Cleo Dahl", "cleo@berg.example"],
    ["D", "Dan Falk", "No job title"],
  ]);
  const query = { kind: "contact", where: [{ field: "companies", is: "is", value: "berg" }] };
  expect(p.asked).toEqual([query]);
  await page.getByRole("link", { name: /Bo Ek/ }).click();
  expect(p.opened).toEqual([["bo", { from: query, separate: false }]]);
});

it("goes on in the contacts when somebody comes back from one of them", async () => {
  await page.viewport(1200, 700);
  await open(few, {
    trail: { kind: "contact", where: [{ field: "companies", is: "is", value: "berg" }] },
  });
  await expect.element(tab("Contacts")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => lines().length).toBe(4);
});

it("keeps a new contact first until somebody leaves the tab", async () => {
  await page.viewport(1200, 700);
  const p = await open(few);
  await tab("Contacts").click();
  await expect.poll(() => lines().length).toBe(4);
  await userEvent.keyboard("n");
  p.saves(contact("zoe", "Zoë Lind"));
  const names = () => lines().map(([, ...said]) => said.slice(0, -1).join(" "));
  const old = ["Ada Holm", "Bo Ek", "Cleo Dahl", "Dan Falk"];
  await expect.poll(names).toEqual(["Zoë Lind New", ...old]);
  // They chose another company in the window.
  await page.getByRole("button", { name: "New contact" }).click();
  p.saves(contact("yan", "Yan", { companies: [{ id: "lind" }] }));
  await page.getByRole("button", { name: "New contact" }).click();
  p.saves(contact("xi", "Xi Lund"));
  await expect.poll(names).toEqual(["Xi Lund New", "Zoë Lind New", ...old]);
  await tab("Activity").click();
  await tab("Contacts").click();
  await expect.poll(names).toEqual(old);
});

it("draws only the lines in sight of five thousand", async () => {
  await page.viewport(1200, 700);
  await open(Array.from({ length: 5000 }, (_, at) => contact(`c${at}`, `Name ${at}`)));
  await tab("Contacts").click();
  await expect.element(tab("Contacts")).toHaveTextContent("Contacts5,000");
  await expect.poll(() => lines().length).toBeGreaterThan(10);
  const box = document.querySelector("li")!.closest(".page-scroll")!;
  // Whoever goes far gets there as the IDs come.
  await expect
    .poll(() => {
      box.scrollTop = box.scrollHeight;
      return lines().at(-1)?.[1];
    })
    .toBe("Name 4999");
  expect(lines().length).toBeLessThan(60);
  const last = [...document.querySelectorAll("li")].at(-1)!.getBoundingClientRect();
  expect(last.bottom).toBeLessThanOrEqual(box.getBoundingClientRect().bottom);
});

it("says that nobody is there, and offers a Viewer nothing", async () => {
  await page.viewport(1200, 700);
  await open([], { canEdit: false });
  await tab("Contacts").click();
  await expect.element(page.getByText("Nobody here yet")).toBeVisible();
  expect(page.getByRole("button", { name: "New contact" }).query()).toBeNull();
  expect(tab("Contacts").element().textContent).toBe("Contacts");
});

it("says when it could not load them, and tries again", async () => {
  await page.viewport(1200, 700);
  const p = await open(few, { answers: false });
  await tab("Contacts").click();
  await expect.element(page.getByText("Could not load the contacts")).toBeVisible();
  p.now.answers = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => lines().length).toBe(4);
});

it("begins with the details on a phone, and has three tabs", async () => {
  await page.viewport(375, 700);
  await open(few);
  await expect.element(tab("Details")).toHaveAttribute("aria-selected", "true");
  await tab("Contacts").click();
  await expect.poll(() => lines().length).toBe(4);
  await page.viewport(1200, 700);
});
