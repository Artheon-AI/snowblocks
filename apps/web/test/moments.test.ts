import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { gistIn, gistOf, rowOf } from "@/features/native-blocks/notes/gist";
import { agoIn, periodIn, timeIn, whenIn, wholeMoment } from "@/lib/moments";

const zone = "Europe/Prague";
beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-16T13:30:00Z") }));
afterEach(() => void vi.useRealTimers());

test("a moment is as long ago as the calendar of the workspace says", () => {
  const says = (at: string) => agoIn(at, zone);
  expect(says("2026-12-15T23:10:00Z")).toBe("today");
  expect(says("2026-12-15T22:50:00Z")).toBe("yesterday");
  expect(says("2026-12-14T12:00:00Z")).toBe("2 days ago");
  expect(says("2026-12-03T12:00:00Z")).toBe("13 days ago");
  expect(says("2026-12-02T12:00:00Z")).toBe("2 weeks ago");
  expect(says("2026-10-17T12:00:00Z")).toBe("2 months ago");
  expect(says("2025-12-16T12:00:00Z")).toBe("over a year ago");
});

test("the end of a line has the hour today and the day before that", () => {
  const says = (at: string) => whenIn(at, zone);
  expect(says("2026-12-16T13:29:30Z")).toBe("Just now");
  expect(says("2026-12-16T07:20:00Z")).toBe("08:20");
  expect(says("2026-12-15T07:20:00Z")).toBe("Yesterday");
  expect(says("2026-12-03T07:20:00Z")).toBe("3 Dec");
  expect(wholeMoment("2026-12-16T07:20:00Z", zone)).toBe("Wednesday 16 December 2026, 08:20");
});

test("a long list has a heading for each time, by the calendar of the workspace", () => {
  const says = (at: string) => [periodIn(at, zone, "2026-12-16"), timeIn(at, zone, "2026-12-16")];
  expect(says("2026-12-15T23:10:00Z")).toEqual(["Today", "00:10"]);
  expect(says("2026-12-15T22:50:00Z")).toEqual(["Yesterday", "23:50"]);
  expect(says("2026-12-14T12:00:00Z")).toEqual(["This week", "14 Dec"]);
  expect(says("2026-12-10T12:00:00Z")).toEqual(["This week", "10 Dec"]);
  expect(says("2026-12-09T12:00:00Z")).toEqual(["Last week", "9 Dec"]);
  expect(says("2026-12-03T12:00:00Z")).toEqual(["Last week", "3 Dec"]);
  expect(says("2026-12-02T12:00:00Z")).toEqual(["December", "2 Dec"]);
  expect(says("2025-11-02T12:00:00Z")).toEqual(["November 2025", "2 Nov 2025"]);
});

test("the row of a note leaves out a greeting, and begins where somebody finds what they look for", () => {
  const says = (text: string, search = "") => rowOf(text, () => "Nora Lind", search);
  const nora = "@[member:9f1c1c86-3c0b-4a52-9d55-0d1f5a1b2c3d]";
  // The server says the same of these, see `lines.rs`.
  expect(says("Hi Nora,\n\nthe offer is out.\n\nBo")).toBe("The offer is out.");
  expect(says(`Good morning ${nora},\n\nyes.`)).toBe("Yes.");
  expect(says("Highlights,\n\n- Prices\n- Terms and dates")).toBe(
    "Highlights, Prices. Terms and dates",
  );
  expect(says("Hi Nora, the offer is out.")).toBe("Hi Nora, the offer is out.");
  expect(says("Agreed")).toBe("Agreed");
  const met = "We met on the first floor and spoke about the new office near the lighthouse.";
  expect(says(met, "Lighthouse")).toBe("…new office near the lighthouse.");
  expect(says(met, "near  the")).toBe("…about the new office near the lighthouse.");
  expect(says(met, "lighthouse floor")).toBe(met);
  expect(says(met, "harbour")).toBe(met);
  const kai = `${"Straße ".repeat(8)}mit der Řezníková am Kai`;
  expect(says(kai, "reznikova")).toBe("…Straße Straße mit der Řezníková am Kai");
  expect(says(`${"a".repeat(100)}lighthouse`, "lighthouse")).toBe(`…${"a".repeat(20)}lighthouse`);
});

test("the first words of a note have a stop between its lines and no signs of its format", () => {
  const nameOf = () => "Ada Holm";
  const id = "00000000-0000-4000-8000-000000000001";
  expect(
    gistOf(`## Visit\n\n- [ ] Call @[contact:${id}]\n- **Send** the price\n\nDone!`, nameOf),
  ).toBe("Visit. Call Ada Holm. Send the price. Done!");
  expect(gistOf("\n\n", nameOf)).toBe("");
});
test("the first words from the server say that there is more, and end with a whole word", () => {
  expect(gistIn("All of it.")).toBe("All of it.");
  const long = `${"word ".repeat(31)}and the weather`;
  expect(gistIn(long.slice(0, 160))).toBe(`${"word ".repeat(31)}and…`);
  expect(gistIn("x".repeat(160))).toBe(`${"x".repeat(160)}…`);
});
