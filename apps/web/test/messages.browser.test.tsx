import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds, recordKinds } from "@/features/native-blocks/crm/kinds";
import { useUndoKey } from "@/features/records/use-keys";
import { Messages, useUndoLast } from "@/features/records/messages";
import { RecordsProvider } from "@/features/records/source";
import { useShortcuts } from "@/features/shell/use-shortcuts";
import { createRecords } from "@/sync/records/records";
import type { Field, Undone } from "@/sync/records/types";
import "@/styles/globals.css";
import { jobTitle } from "./records/job-title";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "location", name: "Location", ...about, type: "text", longest: 200, lines: false },
  { field: "emails", name: "Email addresses", ...about, type: "email", most: 20 },
  {
    field: "companies",
    name: "Companies",
    ...about,
    type: "link",
    kind: "company",
    most: 20,
    parts: [jobTitle],
  },
];
const berg = { kind: "company", id: "berg", version: 1, name: "Berg" };
const [ada, other] = [
  { kind: "contact", id: "ada", version: 1, name: "Ada Holm" },
  { kind: "contact", id: "other", version: 1, name: "Other Ida" },
];
const others = [1, 2, 3, 4, 5].map((n) => {
  return { kind: "contact", id: `ida-${n}`, version: 1, name: "One Ida" };
});
const point = { revision: 1, mark: "one" };
let searches = 0;
const nothing = () => {};
const search = () => {
  searches++;
};
/** Whoever looks at another page and comes back. */
let show: (isShown: boolean) => void;
function Page() {
  const [isShown, set] = useState(true);
  useEffect(() => void (show = set), []);
  return (
    isShown && (
      <Toast.Provider>
        <Keys />
        <Messages />
      </Toast.Provider>
    )
  );
}
const Keys = () => {
  useUndoKey(useUndoLast());
  useShortcuts({ off: false, search, settings: nothing, step: nothing, home: nothing });
  return <input aria-label="A field" />;
};

/** A page whose server answers each undo with this. */
async function open(
  undone: Partial<Undone> = {},
  taken: object[] = [],
  /** What goes on without those in the trash. */
  stays: Record<string, Record<string, number>> = {},
) {
  const nothing = () => Promise.resolve(undefined);
  const nobody = { linked: [], people: [] };
  const engine = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        add: nothing,
        history: nothing,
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
        put: nothing,
      },
      list: nothing,
      stays: (id) => Promise.resolve(stays[id]),
      subjects: () => Promise.resolve(undefined),
      save: () => Promise.resolve({ version: 2, revision: 2, mark: "two" }),
      read: () => Promise.resolve({ ...point, records: [ada, other, berg, ...others], ...nobody }),
      fields: () => Promise.resolve(fields),
      move: () => Promise.resolve({ ...point, mark: "moved", taken: taken as never }),
      undo: (undo) => {
        const none = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        return Promise.resolve({ undo, ...none, ...nobody, ...point, ...undone });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await engine.learn("contact");
  engine.show(["ada", "other"]);
  await expect.poll(() => engine.get("ada")).toBeDefined();
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider
        kinds={recordKinds}
        {...{ people, canEdit: true }}
        records={engine}
        open={() => {}}
        beside={() => {}}
      >
        <Page />
      </RecordsProvider>
    </QueryClientProvider>,
  );
  return engine;
}
/** The newest message says this. */
const says = (text: string) =>
  expect
    .poll(() => {
      const title = document.querySelector("[role=dialog]")?.getAttribute("aria-labelledby");
      return title && document.getElementById(title)?.textContent.trim();
    })
    .toBe(text);
const stayed = { kind: "contact", id: "ada", field: "location", because: "changed" } as const;

it("says who went to the trash, and Undo brings them back", async () => {
  const records = await open();
  records.delete(ada!);
  await says("Ada Holm is in the trash");
  await page.getByRole("button", { name: "Undo" }).click();
  await says("Ada Holm is back");
});

it("says what stays without a company or a contact", async () => {
  const records = await open({}, [], { berg: { contact: 2, deal: 1 }, ada: { deal: 1 } });
  records.show(["berg"]);
  await expect.poll(() => records.get("berg")).toBeDefined();
  records.delete(berg);
  await says("Berg is in the trash. Its 2 contacts and 1 open deal stay.");
  records.delete(ada!);
  await says("Ada Holm is in the trash. Their 1 open deal stays.");
});

it("does not say that nothing stays while nobody knows", async () => {
  const records = await open();
  records.delete(ada!);
  await says("Ada Holm is in the trash");
});

it("says how much of a run was erased since", async () => {
  const records = await open({ changes: 3, erased: 2 });
  records.undo("run", { did: "run", changes: 5 });
  await says("Took back 3 changes. What 2 others did was erased since");
});

it("lets the message about something go once it was taken back, wherever that was", async () => {
  const records = await open();
  const ends = async (said: string) => {
    await says(said);
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(1);
  };
  records.delete(ada!);
  await says("Ada Holm is in the trash");
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await ends("Ada Holm is back");
  // The page of a change has an Undo as well, and a record in the trash has Restore.
  records.undo(records.acts().at(-1)!.change!, { did: "deleted", ...ada! });
  await ends("Ada Holm is in the trash");
  records.restore(ada!);
  await ends("Ada Holm is back");
  // Something else that happened to the record is still true.
  records.set({ ...ada!, column: "location" }, "Oslo");
  await expect.poll(() => records.open("ada")).toHaveLength(0);
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await says("Undone: changed the location of Ada Holm");
  await expect.element(page.getByText("Ada Holm is back")).toBeVisible();
});

it("takes back the last thing with the keyboard, but not while somebody types", async () => {
  const records = await open();
  records.set({ ...ada!, column: "location" }, "Oslo");
  const field = page.getByRole("textbox");
  await field.click();
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  expect(records.acts()).toHaveLength(0);
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await says("Undone: changed the location of Ada Holm");
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await says("Nothing to undo");
});

it("hears the keys however many messages there are", async () => {
  const records = await open();
  for (const { id } of others) records.delete({ kind: "contact", id });
  await expect.poll(() => document.querySelector("[role=dialog][inert]")).not.toBeNull();
  // One whose buttons do nothing is not shown.
  await expect.element(page.getByRole("button", { name: "Undo" }).nth(2)).toBeVisible();
  for (const one of document.querySelectorAll("[role=dialog][inert]"))
    expect(one.checkVisibility()).toBe(false);
  await userEvent.keyboard("{Control>}k{/Control}");
  expect(searches).toBe(1);
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await says("One Ida is back");
});

it("never says that something went back while its values stayed", async () => {
  const one = { ...stayed, now: "Porto", want: null };
  const records = await open({ records: 0, stayed: [one], stayed_count: 1 });
  records.undo("change", { did: "edited", at: { ...ada!, column: "location" } });
  await says("The location of Ada Holm stayed Porto. The undo wanted it empty. It changed since.");
});

it("says how much of a run stayed, and stays until somebody read it", async () => {
  const taken = { ...stayed, field: "emails", because: "taken" } as const;
  const undone = { changes: 340, records: 338, stayed: [stayed, taken], stayed_count: 2 };
  const records = await open(undone);
  records.undo("run", { did: "run", changes: 340 });
  await says("Took back 340 changes, but 2 values stayed as they were.");
});

it("is there again after another page until somebody dismissed it", async () => {
  const undone = { changes: 340, records: 338, stayed: [stayed, stayed], stayed_count: 2 };
  const records = await open(undone);
  const text = "Took back 340 changes, but 2 values stayed as they were.";
  records.undo("run", { did: "run", changes: 340 });
  await says(text);
  const leave = async () => {
    show(false);
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    show(true);
  };
  await leave();
  await says(text);
  document.querySelector<HTMLElement>("[aria-label=Dismiss]")!.click();
  await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
  await leave();
  await expect.element(page.getByLabelText("A field")).toBeVisible();
  expect(page.getByRole("dialog").elements()).toHaveLength(0);
});

it("says that a job title stayed, and not the company", async () => {
  const at = (job_title?: string) => ({ id: "berg", ...(job_title && { job_title }) });
  const one = { kind: "contact", id: "ada", field: "companies", because: "changed" } as const;
  const title = { ...one, now: at("CTO"), want: at("CEO") };
  const records = await open({ records: 0, stayed: [title], stayed_count: 1 });
  records.undo("change", { did: "changed", ...ada! });
  await says(
    "The job title of Ada Holm at Berg stayed CTO. The undo wanted CEO. It changed since.",
  );
});

it("tells records that stayed from values that did", async () => {
  const whole = { kind: "contact", id: "ada", because: "changed" } as const;
  const none = { changes: 1, records: 0 };
  const records = await open({ ...none, stayed: [whole, whole], stayed_count: 2 });
  records.undo("change", { did: "save", records: 2 });
  await says("Nothing was taken back: 2 records stayed as they were.");
});

it("counts values and records that stayed when it was both", async () => {
  const whole = { kind: "contact", id: "ada", because: "changed" } as const;
  const undone = { changes: 9, records: 4, stayed: [whole, stayed], stayed_count: 5 };
  const records = await open(undone);
  records.undo("run", { did: "run", changes: 9 });
  await says("Took back 9 changes, but 5 values and records stayed as they were.");
});

it("names the address that somebody else has now", async () => {
  const records = await open({}, [{ field: "emails", value: "ada@holm.example", has: other }]);
  records.restore(ada!);
  await says("Ada Holm is back, without ada@holm.example. Other Ida has it now.");
});

it("says what stayed also when it took back a single change", async () => {
  const undone = { changes: 1, records: 1, stayed: [stayed], stayed_count: 1 };
  const records = await open(undone);
  records.undo("run", { did: "run", changes: 1 });
  await expect
    .poll(() => page.getByRole("dialog").element().textContent)
    .toContain("Took back 1 change, but one value stayed as it was.");
});

it("names nobody when different ones have the addresses now", async () => {
  const [email, has] = [{ field: "emails" }, others[0]!];
  const records = await open({}, [
    { ...email, value: "ada@holm.example", has: other },
    { ...email, value: "holm@berg.example", has },
  ]);
  records.restore(ada!);
  const without = "without ada@holm.example, holm@berg.example";
  await says(`Ada Holm is back, ${without}. Others have them now.`);
});

it("says so when it was taken back already", async () => {
  const records = await open({ changes: 0, records: 0 });
  records.undo("change", { did: "changed", ...ada! });
  await says("This was taken back already");
  expect(page.getByRole("button", { name: "Undo" }).elements()).toHaveLength(0);
});
