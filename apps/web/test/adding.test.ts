import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { useAdding } from "@/features/blocks/adding";
import { appOf } from "@/features/blocks/apps";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Block, Change, Problem } from "@/sync/types";

afterEach(cleanup);

const block = (name: string, more: Partial<Block> = {}): Block => ({
  ...{ block_id: name, version: 1, name, destination: `https://${name}.example/`, app: null },
  ...{ paint: "blue", glyph: null, personal: false },
  ...more,
});
const app = (id: string) => appOf(id)!;
type Asked = Parameters<WorkspaceBlocks["add"]>[0];

/** The window of an Owner in a workspace with these blocks. */
function open(blocks: Block[]) {
  const sent: Asked[] = [];
  let closed = false;
  /** What the instance says to each, by its name. Otherwise it is added. */
  const answers: Record<string, () => Problem> = {};
  const add = (asked: Asked): Promise<Change | Problem> => {
    sent.push(asked);
    const problem = answers[asked.name]?.();
    return Promise.resolve(problem ?? ({ position: sent.length } as Change));
  };
  const list = (blocks: Block[], more: object = {}) =>
    ({
      blocks,
      add,
      seen: [],
      context: {},
      restored: false,
      ...more,
    }) as unknown as WorkspaceBlocks;
  const { result, rerender } = renderHook(
    (list: WorkspaceBlocks) =>
      useAdding({
        ...{ list, role: "owner", words: "", setPending: () => {} },
        close: () => (closed = true),
      }),
    { initialProps: list(blocks) },
  );
  return {
    now: () => result.current,
    hears: (blocks: Block[], more?: object) => rerender(list(blocks, more)),
    do: (what: (adding: ReturnType<typeof useAdding>) => void) => act(() => what(result.current)),
    async add() {
      sent.length = 0;
      await act(async () => result.current.add());
      return sent.map(({ name, paint, personal }) => [name, paint, personal]);
    },
    ...{ sent, answers, closed: () => closed },
  };
}

it("suggests nothing for everyone that only the person who adds it knows", async () => {
  const at = open([
    block("Wiki", { paint: "blue" }),
    block("Salesforce", {
      ...{ app: "salesforce", paint: "teal", personal: true },
      destination: "https://my-doctor.my.salesforce.com/",
    }),
  ]);
  const another = () => at.now().suggestion(app("salesforce"));
  expect(another()).toEqual({ name: "Salesforce", destination: "", paint: "teal" });
  expect(at.now().names).toEqual(["Wiki"]);
  at.do((adding) => adding.setPersonal(true));
  // For themselves all of theirs count. The address is theirs to type, because they can still
  // choose everyone after that.
  expect(another()).toEqual({ name: "Salesforce 2", destination: "", paint: "green" });
  expect(at.now().names).toEqual(["Wiki", "Salesforce"]);

  // A suggestion they left as it was is made anew for whoever it goes to in the end.
  const destination = "https://acme.my.salesforce.com/";
  const wanted = { ...another(), destination, glyph: "logo", app: "salesforce" } as const;
  at.do((adding) => void adding.tickMade(wanted, app("salesforce"), wanted));
  const ours = { ...wanted, name: "Our sales" };
  at.do((adding) => void adding.tickMade(ours, app("salesforce"), wanted));
  const names = () => at.now().chosen.map(({ name }) => name);
  expect(names()).toEqual(["Salesforce 2", "Our sales"]);
  at.do((adding) => adding.toggle("apollo"));
  at.do((adding) => adding.setPersonal(false));
  expect(names()).toEqual(["Apollo", "Salesforce", "Our sales"]);
  expect(await at.add()).toEqual([
    ["Apollo", "teal", false],
    ["Salesforce", "teal", false],
    ["Our sales", "teal", false],
  ]);
  expect(at.closed()).toBe(true);
});

it("knows a suggestion again when their blocks change while the form is open", () => {
  const mine = block("Notion 2", { app: "notion", paint: "teal", personal: true });
  const at = open([block("Notion", { app: "notion" }), mine]);
  at.do((adding) => adding.setPersonal(true));
  const start = { ...at.now().suggestion(app("notion")), glyph: "logo" } as const;
  expect(start).toMatchObject({ name: "Notion 3", paint: "green" });
  at.hears([block("Notion", { app: "notion" })]);
  at.do((adding) => void adding.tickMade({ ...start, app: "notion" }, app("notion"), start));
  at.do((adding) => adding.setPersonal(false));
  expect(at.now().chosen).toMatchObject([{ name: "Notion 2", wanted: { paint: "teal" } }]);
});

it("suggests the address that everyone has already", () => {
  const destination = "https://acme.my.salesforce.com/";
  const at = open([
    block("Mine", { app: "salesforce", personal: true }),
    block("Sales", { app: "salesforce", destination }),
  ]);
  expect(at.now().suggestion(app("salesforce")).destination).toBe(destination);
});

it("adds for nobody else than it says while an answer is missing", async () => {
  const at = open([]);
  at.do((adding) => adding.toggle("notion"));
  at.answers.Notion = () => "unknown";
  await at.add();
  const first = at.sent[0]!;
  expect(at.now().lost.map(({ id }) => id)).toEqual(["notion"]);
  // It may be there. So it stays ticked, and with it whoever it is for.
  at.do((adding) => adding.toggle("notion"));
  expect(at.now().isTicked("notion")).toBe(true);
  at.do((adding) => adding.toggle("clay"));
  at.answers.Clay = () => "unknown";
  await at.add();
  await at.add();
  // Everything is asked for again as it was, and nothing is forgotten on the way.
  expect(at.now().lost.map(({ id }) => id)).toEqual(["clay", "notion"]);
  expect(at.sent.find(({ name }) => name === "Notion")).toEqual(first);
  at.answers.Clay = () => "block_changed";
  delete at.answers.Notion;
  await at.add();
  expect(at.now().lost).toEqual([]);
  expect(at.now().added).toEqual(["Notion"]);
});

it("says that someone else added an app that was ticked", async () => {
  const at = open([]);
  for (const id of ["notion", "clay"]) at.do((adding) => adding.toggle(id));
  at.hears([block("Notion", { app: "notion" })]);
  expect(at.now().chosen.map(({ name }) => name)).toEqual(["Clay"]);
  expect(at.now().already.map(({ name }) => name)).toEqual(["Notion"]);
  expect(await at.add()).toEqual([["Clay", "teal", false]]);
});

it("adds nothing more to a workspace that was restored meanwhile", async () => {
  for (const how of ["refused", "heard"]) {
    const at = open([]);
    for (const id of ["apollo", "clay", "notion"]) at.do((adding) => adding.toggle(id));
    at.answers.Clay = () => {
      if (how === "refused") return "restored";
      at.hears([], { restored: true });
      return "app_unavailable";
    };
    const sent = await at.add();
    expect(sent.map(([name]) => name)).toEqual(["Apollo", "Clay"]);
    expect(at.now().skipped).toEqual(["notion"]);
    expect(at.now().isTicked("notion")).toBe(true);
    expect(at.closed()).toBe(false);
  }
});
