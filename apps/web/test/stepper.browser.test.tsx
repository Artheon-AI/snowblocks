import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/crm/kinds";
import { Stepper } from "@/features/crm/stepper";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { News } from "@/sync/records/types";

/** So many come in one answer. */
const PART = 1000;

it("finds a record again that moved far down, and looks for none that left the list", async () => {
  let revision = 1;
  let ids = Array.from({ length: 5000 }, (_, at) => `id-${String(at)}`);
  let asked = 0;
  const point = () => ({ revision, mark: `at ${String(revision)}`, depends_on: ["contact"] });
  const nothing = () => Promise.resolve(undefined);
  const contact = (id: string) => ({ kind: "contact", id, version: revision, name: id });
  const records = createRecords(
    kinds,
    {
      ...{ save: nothing, history: nothing, fields: nothing, similar: nothing },
      ...{ add: nothing, move: nothing, undo: nothing, erase: nothing },
      list: () =>
        Promise.resolve({
          ...{ ...point(), linked: [], people: [], count: ids.length, next: "50" },
          records: ids.slice(0, 50).map(contact),
        }),
      ids(_, cursor) {
        asked++;
        const to = Number(cursor) + PART;
        const next = to < ids.length ? String(to) : null;
        return Promise.resolve({ ...point(), ids: ids.slice(Number(cursor), to), next });
      },
      read: (all) =>
        Promise.resolve({ ...point(), linked: [], people: [], records: all.map(contact) }),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  const change = (next: string[]) => {
    const before = records.point();
    ids = next;
    revision++;
    const changed = [{ kind: "contact", id: "id-1" }];
    const news: News = { ...point(), known: true, changed, many: [] };
    records.hear(before, news);
  };
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider {...{ records, people, canEdit: true, open: () => {} }}>
        <Stepper kind="contact" id="id-1" trail={{ kind: "contact" }} />
      </RecordsProvider>
    </QueryClientProvider>,
  );
  await expect.element(page.getByText("2 of 5,000 in Contacts")).toBeVisible();
  const others = ids.filter((id) => id !== "id-1");
  asked = 0;
  change(others);
  const counted = () => records.list({ kind: "contact" }).get().count;
  await expect.poll(counted, { timeout: 10_000 }).toBe(4999);
  await expect.element(page.getByText(/ in Contacts$/)).not.toBeInTheDocument();
  await new Promise((go) => setTimeout(go, 200));
  // Only as many as were known before, and not all of them.
  expect(asked).toBe(1);
  change([...others, "id-1"]);
  await expect.element(page.getByText("5,000 of 5,000 in Contacts")).toBeVisible();
  change(others.toSpliced(1, 0, "id-1"));
  await expect.element(page.getByText("2 of 5,000 in Contacts")).toBeVisible();
});
