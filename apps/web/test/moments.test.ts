import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { gistOf } from "@/features/native-blocks/notes/gist";
import { agoIn, wholeMoment, whenIn } from "@/lib/moments";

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

test("the first words of a note have a stop between its lines and no signs of its format", () => {
  const nameOf = () => "Ada Holm";
  const id = "00000000-0000-4000-8000-000000000001";
  expect(
    gistOf(`## Visit\n\n- [ ] Call @[contact:${id}]\n- **Send** the price\n\nDone!`, nameOf),
  ).toBe("Visit. Call Ada Holm. Send the price. Done!");
  expect(gistOf("\n\n", nameOf)).toBe("");
});
