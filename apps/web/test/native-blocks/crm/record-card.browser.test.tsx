import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Card } from "@/features/native-blocks/crm/board/card";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { createRecords } from "@/sync/records/records";
import type { Field, Option, Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { own } from "../../own-fields";
import { InCrm } from "./in-crm";

const line = (field: string, name: string) =>
  ({
    ...{ field, name, needed: false, made: false, operators: [] },
    ...{ type: "text", longest: 200, lines: false },
  }) as Field;
const fields = [
  ...[line("name", "Name"), line("location", "Location"), own("number", "Fleet size")],
  ...[own("choice", "Tier"), own("rating", "Fit"), own("yes_no", "Strategic")],
  ...[own("text", "Nickname"), own("several", "Markets")],
];
const berg = {
  ...{ kind: "company", id: "berg", version: 1, name: "Berg", location: "" },
  ...{ "own.choice": "north", "own.number": 1250.5, "own.rating": 4 },
  ...{ "own.text": "The big one", "own.several": ["south", "west"] },
};
const nothing = () => {};

it("says on the card of a company the first four of its columns that say something", async () => {
  const point = { revision: 1, mark: "one" };
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: () => Promise.resolve(fields),
      read: () => Promise.resolve({ ...point, records: [berg], linked: [], people: [] }),
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: nothing, unsaved: nothing });
  await records.learn("company");
  records.show(["berg"]);
  await expect.poll(() => records.seen("berg")).toBeTruthy();
  await render(
    <InCrm records={records}>
      <Card
        {...{ kind: "company", id: "berg", from: { kind: "company" } }}
        stage={{ id: "n", name: "Prospect", colour: "blue" } as Option}
        shows={["name", ...fields.slice(1).map(({ field }) => field)]}
        {...{ isOpened: false, hasSide: false, canTick: true, isTicked: false }}
        {...{ isTicking: false, isLanded: false }}
        acts={{
          ...{ press: nothing, key: nothing, focus: nothing, tick: nothing },
          ...{ beside: nothing, hold: nothing },
        }}
      />
    </InCrm>,
  );
  const card = page.getByRole("article", { name: "Berg, Prospect" });
  await expect.element(card).toBeVisible();
  const names = () => [...card.element().querySelectorAll("dt")].map((one) => one.textContent);
  // The location is empty, and what comes after the fourth has no room.
  expect(names()).toEqual(["Fleet size", "Tier", "Fit", "Nickname"]);
  await expect.element(card.getByText("1,250.5")).toBeVisible();
  await expect.element(card.getByText("North")).toBeVisible();
  await expect.element(card.getByText("South")).not.toBeInTheDocument();
});
