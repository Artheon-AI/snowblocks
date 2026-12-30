import { createClientWith } from "@snowblocks/api-client";
import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { Currencies } from "@/features/native-blocks/crm/settings/currencies";
import type { TeamProps } from "@/features/team/types";
import { createRecords } from "@/sync/records/records";
import type { Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

type Other = {
  currency: string;
  rate?: string;
  typed: boolean;
  old?: boolean;
  day?: string;
  used?: number;
};
type Wish = { currency: string; from: string; to: string };

/** The currencies of a workspace, over a server that keeps them and knows the rate of the pound. */
async function open(given: Other[], { locked = false } = {}) {
  let own = "EUR";
  let others = given;
  const asked: (Wish | string)[] = [];
  const says = (one?: Other) => (!one ? "none" : one.typed ? one.rate! : "daily");
  function change({ currency, from, to }: Wish) {
    const now = others.find((one) => one.currency === currency);
    if (![from, to].includes(says(now))) return "settings_changed";
    others = others.filter((one) => one !== now);
    const rate = to !== "daily" ? to : currency === "GBP" ? "1.153" : undefined;
    if (to !== "none") others.push({ currency, typed: to !== "daily", ...(rate && { rate }) });
    return undefined;
  }
  /** With another currency every typed rate is lost, as far as this test needs it. */
  function move(to: string) {
    if (!others.some((one) => one.currency === to && one.rate)) return "no_rate";
    others = [
      ...others.filter((one) => one.currency !== to).map((one) => ({ ...one, typed: false })),
      { currency: own, typed: false, rate: "1.1" },
    ];
    own = to;
    return undefined;
  }
  let show: (own: string) => void = () => {};
  const client = createClientWith("https://north.example.test", async (request) => {
    const { url } = request as Request;
    const body = (await (request as Request).json()) as {
      currency?: Wish;
      to?: { currency: string };
    };
    if (url.endsWith("/crm/settings"))
      return Response.json({
        ...{ creates_companies: true, won_makes_customer: true, asks_bank: true },
        ...{ currency: own, currencies: others.map((one) => ({ old: false, ...one })) },
      });
    asked.push(body.currency ?? body.to!.currency);
    const error = body.currency ? change(body.currency) : move(body.to!.currency);
    show(own);
    return error ? Response.json({ error }, { status: 409 }) : new Response(null, { status: 204 });
  });
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(kinds, new Proxy({} as Requests, { get: () => nothing }), {
    restored: () => {},
    unsaved: () => {},
  });
  function Shown() {
    const [currency, setOwn] = useState("EUR");
    show = setOwn;
    const people = {
      ...{ client, actor: { instance_id: "one", account_id: "nora" } },
      workspace: {
        ...{ workspace_id: "north", membership_id: "n", role: locked ? "editor" : "admin" },
        ...{ time_zone: "UTC", currency },
      },
      ...{ signedOut: () => {}, recheck: () => {} },
    } as unknown as TeamProps;
    return <Currencies {...{ people, locked }} />;
  }
  await page.viewport(800, 700);
  await render(
    <InCrm records={records}>
      <Shown />
    </InCrm>,
  );
  return {
    asked,
    records,
    now: () => others.map((one) => `${one.currency} ${says(one)}`).toSorted(),
  };
}
const rate = (currency: string) => page.getByLabelText(`What one ${currency} is worth in EUR`);
const pound = { currency: "GBP", rate: "1.2", typed: true };

it("takes a rate with a comma, goes back to the bank, and ⌘Z takes back the last change", async () => {
  const p = await open([pound]);
  await userEvent.fill(rate("GBP"), "1,25");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.asked).toEqual([{ currency: "GBP", from: "1.2", to: "1.25" }]);
  await expect.element(page.getByText("Typed by hand")).toBeVisible();
  await page.getByRole("button", { name: "Use the rate of the day for GBP" }).click();
  await expect.element(page.getByText("Today’s rate")).toBeVisible();
  await expect.element(rate("GBP")).toHaveValue("1.153");
  p.records.undoLast();
  await expect.element(rate("GBP")).toHaveValue("1.25");
  await expect
    .element(page.getByRole("region", { name: /notif/i }))
    .toHaveTextContent("Undone: changed the currencies");
});

it("keeps a currency that open deals need, and says of which day an old rate is", async () => {
  await open([
    { currency: "ISK", rate: "0.007", typed: true, used: 3 },
    { currency: "USD", rate: "0.9", typed: false, old: true, day: "2026-12-24" },
    { currency: "VES", typed: false },
  ]);
  await expect.element(page.getByText("Typed by hand, 3 open deals use it")).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^Remove Icelandic/ })).toBeDisabled();
  await expect.element(page.getByText(/^Rate of 24 Dec/)).toBeVisible();
  await expect.element(page.getByText("No rate")).toBeVisible();
  await expect.element(rate("VES")).toHaveValue("");
});

it("asks for a rate before it changes the currency of the workspace, and all of it goes back", async () => {
  const p = await open([pound]);
  const own = page.getByRole("combobox", { name: "Workspace currency" });
  await own.click();
  await userEvent.keyboard("GEL{Enter}");
  const asks = page.getByRole("dialog", { name: "What is one Georgian Lari worth?" });
  await expect.element(asks).toBeVisible();
  await userEvent.keyboard("{Escape}");
  // Nothing of the question lies over the settings after that.
  await own.click();
  await userEvent.keyboard("GEL{Enter}");
  await expect.element(asks.getByLabelText("1 GEL in EUR")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(asks.getByRole("alert")).toBeVisible();
  expect(p.asked).toEqual(["GEL", "GEL"]);
  await userEvent.keyboard("0,33{Enter}");
  await expect
    .poll(() => p.asked.slice(2))
    .toEqual([{ currency: "GEL", from: "none", to: "0.33" }, "GEL"]);
  await expect.element(asks).not.toBeInTheDocument();
  await expect.poll(p.now).toEqual(["EUR daily", "GBP daily"]);
  await expect.poll(() => p.records.lastStep()).toBeDefined();
  p.records.undoLast();
  // With the first currency come back the typed rate, and that there was no other one.
  await expect.poll(p.now).toEqual(["GBP 1.2"]);
});

it("shows whoever cannot change it all of it locked", async () => {
  await open([pound], { locked: true });
  await expect.element(rate("GBP")).toBeDisabled();
  await expect.element(page.getByRole("combobox", { name: "Workspace currency" })).toBeDisabled();
  expect(page.getByRole("button").elements()).toEqual([]);
  await expect.element(page.getByText("Another currency")).not.toBeInTheDocument();
});
