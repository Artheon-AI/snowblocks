import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { OwnRunLine, RecordRunLine, type RunShown } from "@/features/records/run-line";
import { RunWindows } from "@/features/records/run-window";
import { createRecords } from "@/sync/records/records";
import type { Field, PartOfRun, RunCount, RunValue } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const fields: Field[] = [
  { ...about("location", "Location"), type: "text", longest: 200, lines: false },
  { ...about("employees", "Employees"), type: "number", whole: true },
];
const value = (field: string, before: unknown, after: unknown, stands = true): RunValue => ({
  ...{ field, stands, at: "2026-01-06T10:00:00Z" },
  parts: [{ field, before, after }],
});
const company = (id: string, name: string) => ({ kind: "company", id, version: 1, name });
const nora = { name: "Nora Berg", username: "nora" };

/** The lines over the pages and on Holm Tiles, and what an agent of Nora did to two companies. */
async function open({ canEdit = true, me = "nora", quiet = 60_000, keeps = true } = {}) {
  const asked: unknown[] = [];
  let point = { revision: 5, mark: "five" };
  const nobody = { linked: [], people: [] };
  const nothing = () => Promise.resolve(undefined);
  const did: RunCount = {
    ...{ kind: "company", values: 3, records: 2 },
    ...{ added: 0, deleted: 0, restored: 0 },
  };
  const values = {
    holm: [value("location", null, "Oslo"), value("employees", 10, 12, false)],
    lind: [value("location", "Bergen", "Rome")],
  };
  const all = [company("holm", "Holm Tiles"), company("lind", "Lind Marine")];
  const run = {
    run: "one",
    began: 4,
    recent: true,
    quiet: 60_000,
    agent: "Claude Code",
    person: nora,
  };
  const now = { keeps };
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, list: nothing },
      ...{ change: nothing, erase: nothing, put: nothing, similar: nothing, add: nothing },
      ...{ save: nothing, move: nothing, history: nothing },
      fields: () => Promise.resolve(fields),
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, ...nobody },
          records: all.filter(({ id }) => ids.includes(id)),
          runs: { holm: [{ ...run, values: values.holm }] },
        }),
      run: () => {
        asked.push("run");
        const records = [
          { kind: "company", id: "holm", values: values.holm },
          { kind: "company", id: "lind", values: values.lind },
        ];
        const left = records.filter(({ values }) => values.length);
        return Promise.resolve({ ...point, did: [did], records: left, linked: all, people: [] });
      },
      option: () => Promise.resolve(undefined),
      field: () => Promise.resolve(undefined),
      mentions: () => Promise.resolve(undefined),
      large: () => Promise.resolve(undefined),
      job: () => Promise.resolve(undefined),
      stopJob: () => Promise.resolve(undefined),
      stays: () => Promise.resolve(undefined),
      subjects: () => Promise.resolve(undefined),
      trashedFields: () => Promise.resolve(undefined),
      countedFields: () => Promise.resolve(undefined),
      keepRun: (id) => {
        asked.push(["keep", id]);
        return Promise.resolve(now.keeps ? "kept" : undefined);
      },
      undo: (operation, id, part?: PartOfRun) => {
        asked.push(["undo", id, part]);
        values.lind = [];
        point = { revision: 6, mark: "six" };
        return Promise.resolve({
          ...{ ...point, ...nobody, undo: operation, change: "six" },
          ...{ changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0, options: [] },
        });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await records.learn("company");
  records.show(["holm"]);
  await expect.poll(() => records.get("holm")?.name).toBe("Holm Tiles");
  const hear = () =>
    records.hear(
      { ...point, seen: [] },
      {
        ...{ ...point, known: true, changed: [], many: [] },
        runs: {
          mark: "runs",
          live: [{ run: "one", quiet }],
          own: { run: "one", agent: "Claude Code", at: "2026-01-06T10:00:00Z", quiet, did: [did] },
        },
      },
    );
  hear();
  function Page() {
    const [shown, show] = useState<RunShown>();
    return (
      <>
        <section aria-label="Over the pages">
          <OwnRunLine show={show} />
        </section>
        <section aria-label="On the record">
          <RecordRunLine kind="company" id="holm" show={show} />
        </section>
        <RunWindows shown={shown} close={() => show(undefined)} />
      </>
    );
  }
  await render(
    <InCrm
      {...{ records, canEdit }}
      members={[{ ...nora, account_id: me === "nora" ? "nora" : "other", role: "admin" }]}
    >
      <Page />
    </InCrm>,
  );
  return { asked, hear, now };
}
const pages = page.getByRole("region", { name: "Over the pages" });
const record = page.getByRole("region", { name: "On the record" });
const said = (line: typeof pages) => line.getByRole("paragraph");
const button = (name: string) => page.getByRole("button", { name, exact: true });

it("lists each value before and after, and takes back only the one that somebody chose", async () => {
  const { asked } = await open();
  await expect
    .element(said(pages))
    .toHaveTextContent("Claude Code changed 3 values on 2 companies");
  await pages.getByRole("button", { name: "Show" }).click();
  const window = page.getByRole("dialog", { name: "What Claude Code changed" });
  await expect.element(window.getByText("Bergen")).toBeVisible();
  await expect.element(window.getByText("Changed since")).toBeVisible();
  // What somebody changed later is not taken back.
  await expect.element(button("Undo employees of Holm Tiles")).not.toBeInTheDocument();
  await button("Undo location of Lind Marine").click();
  expect(asked).toContainEqual(["undo", "one", { record: "lind", field: "location" }]);
  await expect.element(window.getByRole("link", { name: "Lind Marine" })).not.toBeInTheDocument();
  await expect.element(page.getByText("Location is back to what it was")).toBeVisible();
});

it("puts both lines away at once, and says so until the server knows it", async () => {
  const { asked, hear, now } = await open({ keeps: false });
  await button("Keep the changes and put this away").click();
  await expect.element(said(pages)).not.toBeInTheDocument();
  await expect.element(said(record)).not.toBeInTheDocument();
  now.keeps = true;
  hear();
  await expect.poll(() => asked.filter((one) => String(one) === "keep,one")).toHaveLength(2);
  hear();
  expect(asked).toHaveLength(2);
  await expect.element(said(pages)).not.toBeInTheDocument();
});

it("takes nothing back while the agent is still at work", async () => {
  await open({ quiet: 0 });
  await expect
    .element(said(pages))
    .toHaveTextContent("Claude Code is at work, 3 values on 2 companies so far");
  await expect.element(page.getByRole("button", { name: /Undo|Keep/ })).not.toBeInTheDocument();
});

it("tells others whose agent it was, asks for nothing, and lets a Viewer only look", async () => {
  const { asked } = await open({ me: "other", canEdit: false });
  await expect
    .element(said(record))
    .toHaveTextContent("Claude Code for Nora Berg changed 2 values here");
  await expect.element(record.getByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  await record.getByRole("button", { name: "Show" }).click();
  await expect.element(page.getByRole("dialog").getByText("Oslo")).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^Undo/ })).not.toBeInTheDocument();
  expect(asked).toEqual([]);
});

it("keeps the keyboard on the page once the line is gone with its button", async () => {
  await open({ keeps: true });
  const holder = document.createElement("main");
  holder.innerHTML = '<div data-holds tabindex="-1" aria-label="The page"></div>';
  document.body.append(holder);
  await userEvent.click(button("Keep the changes and put this away"));
  await expect.element(said(pages)).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("The page")).toHaveFocus();
  holder.remove();
});
