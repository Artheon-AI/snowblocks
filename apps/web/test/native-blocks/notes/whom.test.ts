import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createWhom, type Found, type Who } from "@/features/native-blocks/notes/whom";

type Kind = Exclude<Who["mention"], "member">;
const who = (mention: Who["mention"], name: string): Who => ({ mention, id: name, name });
const team = ["Mara Voss", "Otto Marsh", "Sam Lind"].map((name) => who("member", name));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A list whose answers come when the test says so. */
function open({ erased = [] as string[] } = {}) {
  const asked: { kind: Kind; text: string; answer: (names?: string[], isAll?: boolean) => void }[] =
    [];
  const whom = createWhom({
    team,
    find: (kind, text) =>
      new Promise<Found | undefined>((done) =>
        asked.push({
          ...{ kind, text },
          answer: (names, isAll = true) =>
            done(names && { found: names.map((name) => who(kind, name)), isAll }),
        }),
      ),
    isErased: ({ name }) => erased.includes(name),
  });
  const names = () => whom.get().rows.map(({ name }) => name);
  return {
    ...{ whom, asked, names },
    answer: async (kind: Kind, text: string, all?: string[], isAll?: boolean) => {
      asked.find((one) => one.kind === kind && one.text === text)!.answer(all, isAll);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

it("puts names that begin so first, whoever they are of", async () => {
  const { whom, names, answer } = open();
  whom.ask("mar", false);
  await vi.advanceTimersByTimeAsync(0);
  expect(names()).toEqual(["Mara Voss"]);
  await answer("contact", "mar", ["Marek Hora", "Ina Marten"]);
  expect(names()).toEqual(["Mara Voss", "Marek Hora"]);
  await answer("company", "mar", ["Marble"]);
  await answer("deal", "mar", ["Big market"]);
  expect(names()).toEqual([
    ...["Mara Voss", "Marek Hora", "Marble"],
    ...["Otto Marsh", "Ina Marten", "Big market"],
  ]);
});

it("keeps every row in its place, whichever answer comes first", async () => {
  const { whom, names, answer } = open();
  whom.ask("voss", false);
  await vi.advanceTimersByTimeAsync(0);
  expect(names()).toEqual(["Mara Voss"]);
  await answer("deal", "voss", ["Voss renewal"]);
  expect(names()).toEqual(["Mara Voss"]);
  await answer("company", "voss", ["Voss Ltd"]);
  whom.mark(0);
  await answer("contact", "voss", ["Voss Anders"]);
  expect(names()).toEqual(["Mara Voss", "Voss Anders", "Voss Ltd", "Voss renewal"]);
  expect(whom.chosen()?.name).toBe("Mara Voss");
});

it("asks nobody again about what it knows all of", async () => {
  const { whom, asked, names, answer } = open();
  whom.ask("", false);
  await vi.advanceTimersByTimeAsync(0);
  expect(asked.map(({ kind }) => kind)).toEqual(["contact", "company", "deal"]);
  await answer("contact", "", ["Ann Berg"], false);
  await answer("company", "", ["Arc"]);
  await answer("deal", "", []);
  whom.ask("a", false);
  // The best of the contacts are known already, and there can be more of them.
  expect(names()).toEqual(["Ann Berg"]);
  await vi.advanceTimersByTimeAsync(200);
  expect(asked.slice(3).map(({ kind, text }) => `${kind} ${text}`)).toEqual(["contact a"]);
  await answer("contact", "a", ["Ann Berg", "Arne Lie"]);
  expect(names()).toEqual(["Ann Berg", "Arne Lie", "Arc"]);
});

it("waits for a pause, and an old answer takes no place of a newer one", async () => {
  const { whom, asked, names, answer } = open();
  whom.ask("s", false);
  await vi.advanceTimersByTimeAsync(0);
  for (const text of ["sa", "sam", "sam o"]) whom.ask(text, false);
  await vi.advanceTimersByTimeAsync(200);
  expect([...new Set(asked.map(({ text }) => text))]).toEqual(["s", "sam o"]);
  await answer("contact", "sam o", ["Sam Orr"]);
  await answer("contact", "s", ["Sam Ostrom", "Sara Old"], false);
  expect(names()).toEqual(["Sam Orr"]);
});

it("leaves the team when nobody answers, and shows nobody who was erased", async () => {
  const { whom, names, answer } = open({ erased: ["Sam Gone"] });
  whom.ask("sam", false);
  await vi.advanceTimersByTimeAsync(0);
  await answer("contact", "sam", ["Sam Gone", "Sam Orr"]);
  await answer("company", "sam");
  await answer("deal", "sam");
  expect(names()).toEqual(["Sam Lind", "Sam Orr"]);
  expect(whom.get().failed).toBe(true);
  whom.close();
  expect(whom.get()).toEqual({ rows: [], marked: 0, failed: false });
});

it("waits above the text until its rows no longer move", async () => {
  const { whom, names, answer } = open();
  whom.ask("sam", true);
  await vi.advanceTimersByTimeAsync(0);
  expect(names()).toEqual([]);
  await answer("contact", "sam", ["Sam Orr"]);
  expect(names()).toEqual([]);
  await vi.advanceTimersByTimeAsync(700);
  expect(names()).toEqual(["Sam Lind", "Sam Orr"]);
  await answer("company", "sam", ["Samson"]);
  await answer("deal", "sam", []);
  expect(names()).toEqual(["Sam Lind", "Sam Orr"]);
});

it("finds a name without its accents, goes round and has seven rows", async () => {
  const { whom, names, answer } = open();
  whom.ask("zoe", false);
  await vi.advanceTimersByTimeAsync(0);
  await answer(
    "contact",
    "zoe",
    Array.from({ length: 9 }, (_, at) => `Zoë ${String(at)}`),
  );
  expect(names()).toHaveLength(7);
  whom.move(-1);
  expect(whom.chosen()?.name).toBe("Zoë 6");
  whom.move(1);
  expect(whom.chosen()?.name).toBe("Zoë 0");
});
