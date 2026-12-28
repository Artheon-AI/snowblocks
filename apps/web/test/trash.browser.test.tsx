import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/crm/kinds";
import { TrashPage } from "@/features/crm/trash-page";
import { Messages } from "@/features/records/messages";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { Field, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "emails", name: "Email addresses", ...about, type: "email", most: 20 },
  { field: "main_email", name: "Main", ...about, type: "main", of: "emails" },
  { field: "domains", name: "Domains", ...about, type: "domain", most: 20 },
  { field: "main_domain", name: "Main", ...about, type: "main", of: "domains" },
];
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** The trash of a workspace with two contacts in it, and no company. */
async function open(role: { canEdit: boolean; canErase: boolean }, refuses?: "not_trashed") {
  let revision = 1;
  const contact = (id: string, name: string, days: number) => {
    const [emails, version] = [[`${id}@holm.example`], 1];
    const is = { kind: "contact", id, version, name, emails, main_email: emails[0] };
    return { ...is, trashed_at: daysAgo(days) } as RecordData;
  };
  let there: RecordData[] = [];
  let trash = [contact("ida", "Ída Falk", 3.5), contact("nobody", "", 29.5)];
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
      ...{ ids: nothing, similar: nothing, add: nothing, undo: nothing, save: nothing },
      history: nothing,
      list: ({ kind, trash: isTrash }) => {
        const all = isTrash && kind === "contact" ? trash : [];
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
      <RecordsProvider {...{ people, records, ...role }} open={() => {}}>
        <Toast.Provider>
          <div className="flex h-150 w-250 flex-col">
            <TrashPage start="contact" opened={() => {}} />
          </div>
          <Messages />
        </Toast.Provider>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  await expect.element(page.getByText("27 days left").last()).toBeVisible();
  return asked;
}
const button = (name: string) => page.getByRole("button", { name, exact: true });

it("says who is in the trash, and for how long, and brings them back", async () => {
  const asked = await open({ canEdit: true, canErase: false });
  await expect.element(page.getByRole("tab", { name: "Contacts 2" })).toBeVisible();
  await expect.element(page.getByText("Less than a day left").last()).toBeVisible();
  await expect.element(page.getByText("ida@holm.example")).toBeVisible();
  // Only the Owner and Admins erase.
  expect(button("More for Ída Falk").query()).toBeNull();
  await button("Restore Ída Falk").click();
  await expect.element(page.getByText("Ída Falk is back")).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Contacts 1" })).toBeVisible();
  expect(asked).toEqual([["back", "ida"]]);
  await page.getByRole("tab", { name: "Companies" }).click();
  await expect.element(page.getByText("No companies in the trash")).toBeVisible();
});

it("offers a Viewer nothing but to read", async () => {
  await open({ canEdit: false, canErase: false });
  await expect.element(page.getByRole("link", { name: /^Ída Falk/ })).toBeVisible();
  expect(page.getByRole("button").elements()).toHaveLength(0);
});

it("erases only somebody whose name was typed, and says their name nowhere after it", async () => {
  const asked = await open({ canEdit: true, canErase: true });
  await button("More for Ída Falk").click();
  await page.getByRole("menuitem", { name: "Erase now" }).click();
  await expect.element(page.getByText("Erase Ída Falk for good?")).toBeVisible();
  await userEvent.keyboard("Ida{Enter}");
  await expect.element(page.getByText("That is not what the contact is called.")).toBeVisible();
  expect(asked).toEqual([]);
  await userEvent.keyboard(" falk{Enter}");
  await expect.element(page.getByText("The contact is erased")).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Contacts 1" })).toBeVisible();
  expect(asked).toEqual([["erase", "ida"]]);
  await expect.poll(() => document.body.textContent).not.toMatch(/falk/i);
  // Whoever has no name is called by the address.
  await button("More for nobody@holm.example").click();
  await page.getByRole("menuitem", { name: "Erase now" }).click();
  await userEvent.keyboard("nobody@holm.example{Enter}");
  await expect.element(page.getByText("No contacts in the trash")).toBeVisible();
});

it("says so when somebody else brought them back before", async () => {
  await open({ canEdit: true, canErase: true }, "not_trashed");
  await button("More for Ída Falk").click();
  await page.getByRole("menuitem", { name: "Erase now" }).click();
  await userEvent.keyboard("ida falk{Enter}");
  await expect
    .element(page.getByText("This is not in the trash any more, so it stays."))
    .toBeVisible();
});
