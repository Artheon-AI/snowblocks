import { expect, test } from "vitest";

import {
  namesIn,
  readChange,
  readLine,
  recordIn,
  writeLine,
  type Said,
} from "@/features/native-blocks/crm/tasks/line";
import { addDays, dayIn, dayLabel, readDay } from "@/lib/days";
import { chances } from "../notes/generated";
import { about, days, known, lines, wednesday } from "./task-line-examples";

const says = (line: string, now = wednesday) => {
  const { title, day } = readLine(line, now);
  return { title, day };
};
const changed = (line: string, was: Said, now = wednesday) => {
  const { title, day } = readChange(line, was, now);
  return { title, day };
};

test("a day means the same in a line and in a cell", () => {
  for (const [said, day] of days) {
    expect([said, readDay(said, wednesday)]).toEqual([said, day]);
    const line = `Send the plan, ${said}`;
    const title = day ? "Send the plan" : line;
    expect([line, says(line)]).toEqual([line, { title, day }]);
  }
});

for (const [what, examples] of Object.entries(lines))
  test(what, () => {
    for (const [line, title, day] of examples)
      expect([line, says(line)]).toEqual([line, { title, day }]);
  });

test("a line is about one record, by a name with a capital letter", () => {
  for (const [line, id] of about)
    for (const all of [known, known.toReversed()])
      expect([line, recordIn(readLine(line, wednesday), all)?.id]).toEqual([line, id]);
});

test("a page asks only for words that can be a name", () => {
  for (const [line, names] of [
    ["Send proposal to Halden, Friday", ["halden"]],
    ["Call Žofie Nová about the Halden offer, Halden", ["zofie", "nova", "halden"]],
    ["call ines", []],
    ["Write to Bo at B&B", ["write", "b&b"]],
  ] as const)
    expect([line, namesIn(readLine(line, wednesday))]).toEqual([line, names]);
});

// 2026-12-28 to 2027-01-03, and around the end of February in a leap year.
const week = Array.from({ length: 7 }, (_, at) => addDays("2026-12-28", at));
const manyDays = [
  ...week,
  ...["2026-12-16", "2027-01-31", "2027-02-28", "2027-03-01", "2027-03-31", "2027-04-30"],
  ...["2028-02-28", "2028-02-29", "2028-03-01", "2028-12-31"],
];

test("the days of a sentence hold on each weekday, and at the end of a month and a year", () => {
  for (const [now, said, day] of [
    ["2026-12-31", "tomorrow", "2027-01-01"],
    ["2026-12-31", "in 2 days", "2027-01-02"],
    ["2026-12-31", "end of the month", "2026-12-31"],
    ["2026-12-31", "next month", "2027-01-01"],
    ["2026-12-31", "Thursday", "2027-01-07"],
    ["2026-12-31", "1 Dec", "2026-12-01"],
    ["2026-12-31", "30 Nov", "2027-11-30"],
    ["2027-01-01", "31 Dec", "2027-12-31"],
    ["2027-01-31", "end of the month", "2027-01-31"],
    ["2027-01-31", "next month", "2027-02-01"],
    ["2027-01-31", "in a month", "2027-03-02"],
    ["2027-02-28", "tomorrow", "2027-03-01"],
    ["2027-02-28", "29 Feb", undefined],
    ["2028-02-28", "tomorrow", "2028-02-29"],
    ["2028-02-28", "29 Feb", "2028-02-29"],
    ["2028-02-29", "end of the month", "2028-02-29"],
  ] as const) {
    const line = `Send the plan, ${said}`;
    expect([now, line, says(line, now).day]).toEqual([now, line, day]);
  }
});

test("a week begins on Monday in a line too", () => {
  const [sunday, monday] = ["2026-12-13", "2026-12-14"];
  const rest = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const read = (now: string, said: string) => says(`Send the plan, ${said}`, now).day;
  expect(read(sunday, "next week")).toBe(monday);
  expect(read(sunday, "Monday next week")).toBe(monday);
  ["Monday", ...rest].forEach((day, at) =>
    expect([day, read(sunday, `next ${day}`)]).toEqual([day, addDays(monday, at)]),
  );
  [monday, ...rest.map((_, at) => addDays(monday, at + 1))].forEach((now) =>
    expect([now, read(now, "next Sunday")]).toEqual([now, "2026-12-27"]),
  );
  // Each weekday by itself is one of the next seven days.
  const names = ["Monday", ...rest, "Sunday"];
  for (let now = 0; now < 7; now += 1)
    names.forEach((name, at) =>
      expect(read(addDays(monday, now), name)).toBe(addDays(monday, at > now ? at : at + 7)),
    );
});

test("today is the day of the workspace", () => {
  const at = new Date("2026-12-31T23:30:00Z");
  const read = (zone: string) => says("Call Ines tomorrow", dayIn(at, zone)).day;
  expect(read("Europe/Prague")).toBe("2027-01-02");
  expect(read("America/New_York")).toBe("2027-01-01");
});

test("a line is written with a day that reads as the same", () => {
  for (const [day, line] of [
    [undefined, "Call Ines"],
    [wednesday, "Call Ines, Today"],
    ["2026-12-15", "Call Ines, Yesterday"],
    ["2026-12-18", "Call Ines, Friday"],
    ["2026-12-23", "Call Ines, 23 Dec"],
    ["2026-11-20", "Call Ines, 20 Nov"],
    // Its day alone would be the one of next year.
    ["2026-11-02", "Call Ines, 2 Nov 2026"],
    ["2028-01-04", "Call Ines, 4 Jan 2028"],
    ["2019-01-04", "Call Ines, 4 Jan 2019"],
  ] as const)
    expect(writeLine({ title: "Call Ines", day }, wednesday)).toBe(line);
});

const monday = "2027-01-04";
test("a changed line keeps what nobody touched", () => {
  for (const [title, day, line, nextTitle, nextDay] of [
    // As it was.
    ["Ring on Friday", undefined, "Ring on Friday", "Ring on Friday", undefined],
    ["Call Ines", monday, "", "Call Ines", monday],
    ["Call Ines", monday, ", 4 Jan", "Call Ines", monday],
    // Another word gives no day.
    ["Ring on Friday", undefined, "Call on Friday", "Call on Friday", undefined],
    ["Prepare Monday, 4 Jan", undefined, "Plan Monday, 4 Jan", "Plan Monday, 4 Jan", undefined],
    ["Ring on Friday again", undefined, "Ring on Friday", "Ring on Friday", undefined],
    ["Friday: ring", undefined, "Friday: call", "Friday: call", undefined],
    ["Ring on Friday", monday, "Call on Friday, 4 Jan", "Call on Friday", monday],
    ["Ring on Friday", monday, "Call on Friday", "Call on Friday", undefined],
    // The day goes, or becomes another one.
    ["Ring on Friday", monday, "Ring on Friday", "Ring on Friday", undefined],
    ["Ring on Friday", monday, "Ring on Friday,", "Ring on Friday", undefined],
    ["Ring on Friday", monday, "Ring on Friday, tomorrow", "Ring on Friday", "2026-12-17"],
    ["Ring on Friday", undefined, "Ring on Friday, tomorrow", "Ring on Friday", "2026-12-17"],
    ["Carry on", undefined, "Carry on Friday", "Carry on", "2026-12-18"],
    ["Call Ines", undefined, "Call Ines Friday", "Call Ines", "2026-12-18"],
    ["Call Ines", monday, "Call Ines, 31 Feb", "Call Ines, 31 Feb", undefined],
    ["Call Ines", monday, "Friday", "Friday", undefined],
    // A day with its year, and one long ago.
    ["Call Ines", "2028-01-04", "Ring Ines, 4 Jan 2028", "Ring Ines", "2028-01-04"],
    ["Call Ines", "2026-05-04", "Ring Ines, 4 May 2026", "Ring Ines", "2026-05-04"],
    // A time.
    ["Call at 10:30", "2026-12-18", "Ring at 10:30, Friday", "Ring at 10:30", "2026-12-18"],
    ["Call", "2026-12-18", "Call, Friday at 10:30", "Call at 10:30", "2026-12-18"],
    // A day of the sentence counts when somebody types it, and not when they only mend the words.
    ["Slides for Friday", undefined, "Slides for Friday", "Slides for Friday", undefined],
    ["Slides for Friday", undefined, "The slides for Friday", "The slides for Friday", undefined],
    [
      "Slides for Friday",
      undefined,
      "Slides for Friday at 3pm",
      "Slides for Friday at 3pm",
      undefined,
    ],
    ["Slides for Friday", undefined, "Slides for tomorrow", "Slides for tomorrow", "2026-12-17"],
    ["Slides for", undefined, "Slides for Friday", "Slides for Friday", "2026-12-18"],
    ["Slides for", undefined, "Slides for, Friday", "Slides for", "2026-12-18"],
    ["Fair Monday -", undefined, "Fair Monday - Friday", "Fair Monday - Friday", undefined],
    ["Prepare Black", undefined, "Prepare Black Friday", "Prepare Black Friday", undefined],
    ["Slides for Friday", "2026-12-18", "Slides for Friday", "Slides for Friday", undefined],
    [
      "Slides for Friday",
      "2026-12-18",
      "The slides for Friday, Friday",
      "The slides for Friday",
      "2026-12-18",
    ],
    [
      "Slides for Friday",
      "2026-12-18",
      "Slides for Monday, Friday",
      "Slides for Monday",
      "2026-12-18",
    ],
    ["Slides for Friday", "2026-12-18", "Slides for Monday", "Slides for Monday", "2026-12-21"],
    // The first letter.
    ["npm update", undefined, "npm update, Friday", "npm update", "2026-12-18"],
    ["npm update", "2026-12-18", "npm upgrade, Friday", "npm upgrade", "2026-12-18"],
    ["Call Ines", "2026-12-18", "ring Ines, Friday", "Ring Ines", "2026-12-18"],
    ["Call Ines", undefined, "ring Ines", "ring Ines", undefined],
  ] as const)
    expect([title, line, changed(line, { title, day })]).toEqual([
      title,
      line,
      { title: nextTitle, day: nextDay },
    ]);
});

const parts = [
  ...["Call", "Ines", "iPhone", "npm", "on", "by", "due", "until", "the", "Friday", "tomorrow"],
  ...["for", "every", "from", "to", "and"],
  ...[
    "Monday,",
    "4 Jan",
    "20.1.",
    "2.1",
    "next week",
    "in 3 days",
    "at 10:30",
    "3pm",
    "Sun",
    "May",
  ],
  ...[
    "Halden",
    "–",
    "-",
    ",",
    ".",
    ";",
    "a,b",
    "Žofie",
    "end of the month",
    "2027-01-20",
    "Today:",
  ],
];
const someDays = [-4000, -400, -271, -270, -200, -31, -30, -7, -2, -1, 0, 1, 2, 5, 6, 7, 8, 30];
const further = [100, 269, 270, 271, 330, 334, 335, 336, 364, 365, 366, 700, 4000];

test("a line that is written and read again gives the same task", () => {
  const chance = chances(12);
  const pick = <One>(from: readonly One[]) => from[Math.floor(chance() * from.length)]!;
  for (const now of manyDays)
    for (const by of [...someDays, ...further]) {
      const day = addDays(now, by);
      // A usual title needs nobody who knows the task.
      for (const title of [
        "Call Ines",
        "Call Ines at 10:30",
        "Read  it , all. Then call",
        "Carry on",
        "Prepare the slides for Friday",
        "Prepare the slides for Friday at 10:30",
        "Send the report every Monday.",
      ])
        expect(says(writeLine({ title, day }, now), now)).toEqual({ title, day });
      for (let count = 0; count < 20; count += 1) {
        const words = Array.from({ length: 1 + Math.floor(chance() * 6) }, () => pick(parts));
        const title = words.join(pick([" ", " ", "  "]));
        const was = { title, day: chance() < 0.2 ? undefined : day };
        const line = writeLine(was, now);
        const told = [now, line];
        expect([told, changed(line, was, now)]).toEqual([told, was]);
        // One word more in front: the title has it, and everything else stays.
        const more = `Zz ${line}`;
        expect([told, changed(more, was, now)]).toEqual([told, { ...was, title: `Zz ${title}` }]);
        // Without its day it has the same title.
        if (was.day)
          expect([told, changed(title, was, now)]).toEqual([told, { title, day: undefined }]);
        // Another day changes only the day.
        const other = addDays(now, 3);
        const next = `${title}, ${dayLabel(other, now)}`;
        expect([told, changed(next, was, now)]).toEqual([told, { title, day: other }]);
      }
    }
});

test("no word gets lost and none is made up", () => {
  const chance = chances(34);
  const pick = <One>(from: readonly One[]) => from[Math.floor(chance() * from.length)]!;
  let understood = 0;
  for (let count = 0; count < 20_000; count += 1) {
    const now = pick(manyDays);
    const line = Array.from({ length: 1 + Math.floor(chance() * 7) }, () => pick(parts)).join(" ");
    const { title, day } = readLine(line, now);
    if (!day) {
      expect(title).toBe(line);
      continue;
    }
    understood += 1;
    // Beside the title there is only the day, what leads to it, and what stood between them. A time
    // gets its "at".
    const split = (text: string) =>
      (text.toLowerCase().match(/[^\s,;]+/g) ?? [])
        .map((word) => word.replace(/:+$/, ""))
        .filter((word) => /[^–.-]/.test(word));
    const left = split(title.replace(/ at 3pm$/, " 3pm"));
    /** What the title lacks, or nothing if it has a word that the line does not have there. */
    const without = (all: string[], some: string[]) => {
      let at = 0;
      const gone = all.filter((word) => word !== some[at] || !(at += 1));
      return at === some.length ? gone : undefined;
    };
    // A day that belongs to its sentence leaves nothing out.
    if (split(line).join(" ") === split(title).join(" ")) {
      const said = line.replace(/ (?:(?:at|by|until) )?(?:10:30|3pm)$/, "").split(" ");
      const all = said.map((_, at) =>
        readDay(
          said
            .slice(at)
            .join(" ")
            .replace(/[ ,;:.–-]+$/, ""),
          now,
        ),
      );
      expect([line, all.includes(day)]).toEqual([line, true]);
      continue;
    }
    // A word that stands there twice can be the one or the other.
    const both = [
      without(split(line), left),
      without(split(line).toReversed(), left.toReversed())?.toReversed(),
    ];
    const read = both.map((gone) => {
      const said = gone?.filter((word) => !/^(?:on|by|due|until)$/.test(word)).join(" ");
      return said && readDay(said, now);
    });
    expect([line, title, read.find((one) => one === day)]).toEqual([line, title, day]);
  }
  expect(understood).toBeGreaterThan(2000);
});
