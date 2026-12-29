import { expect, test } from "vitest";

import { columnNamed } from "../../records/page";

test.each([
  ["Mary Ann", "Lee", "Mary Ann Leeds", [["last_name", "Lee", "Leeds"]]],
  ["Mary Ann", "Lee", "Maria Ann Lee", [["first_name", "Mary Ann", "Maria Ann"]]],
  ["Ada", "King", "Ada Mary King", [["last_name", "King", "Mary King"]]],
  [
    "Ada",
    "King",
    "Eva  Long",
    [
      ["first_name", "Ada", "Eva"],
      ["last_name", "King", "Long"],
    ],
  ],
  ["Ada", "King", "Ada", [["last_name", "King", null]]],
  ["Ada", undefined, "Ada King", [["last_name", null, "King"]]],
  [
    "Ada",
    "King",
    " ",
    [
      ["first_name", "Ada", null],
      ["last_name", "King", null],
    ],
  ],
])("the name %s %s becomes %s", (first_name, last_name, want, edits) => {
  const saw = { kind: "contact", id: "a", version: 1, name: "", first_name, last_name };
  const found = columnNamed("name").edit(saw, want);
  expect(found.map((e) => [e.field, e.saw, e.want])).toEqual(edits);
});
test.each([
  [
    "a@x.example",
    ["a@x.example", "b@x.example"],
    "B@x.example",
    [
      ["emails", "a@x.example", null],
      ["emails", "b@x.example", "B@x.example"],
      ["main_email", "a@x.example", "B@x.example"],
    ],
  ],
  [
    "a@x.example",
    ["a@x.example"],
    "A@x.example",
    [
      ["emails", "a@x.example", "A@x.example"],
      ["main_email", "a@x.example", "A@x.example"],
    ],
  ],
  [
    "a@x.example",
    ["a@x.example"],
    "",
    [
      ["emails", "a@x.example", null],
      ["main_email", "a@x.example", null],
    ],
  ],
  [
    undefined,
    undefined,
    "a@x.example",
    [
      ["emails", null, "a@x.example"],
      ["main_email", null, "a@x.example"],
    ],
  ],
])("the address %s of %s becomes %s", (main_email, emails, want, edits) => {
  const saw = { kind: "contact", id: "a", version: 1, name: "", main_email, emails };
  const found = columnNamed("main_email").edit(saw, want);
  expect(found.map((e) => [e.field, e.saw, e.want])).toEqual(edits);
});
