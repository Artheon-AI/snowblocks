import { expect, test } from "vitest";

import { tooLong } from "../../../scripts/file-length";
import { blockProblems, recordProblems, sizeOf } from "../../../scripts/rust-rules";

const server = "apps/server/src/native_blocks";
/** What the rule says to one file, beside the CRM and two blocks that no check knows of. */
const inBlocks = (file: string, text: string) =>
  blockProblems([
    { file: `${server}/crm.rs`, text: "mod contacts;" },
    { file: "crates/actions/src/native_blocks/booking.rs", text: "" },
    { file: "apps/server/src/database_tests/native_blocks/leads/lists.rs", text: "" },
    { file, text },
  ]);
const booking = `${server}/booking.rs`;

test("a native block names no other block, and the CRM names none", () => {
  expect(inBlocks(`${server}/crm/contacts.rs`, "\nuse crate::native_blocks::booking::a;")).toEqual([
    expect.stringMatching(/crm\/contacts\.rs:2 names the block booking\. The CRM uses no other/),
  ]);
  for (const file of [
    "apps/cli/src/native_blocks/leads.rs",
    "apps/server/src/database_tests/native_blocks/leads.rs",
    `${server}/leads/lists/http.rs`,
  ])
    expect(inBlocks(file, "native_blocks::booking::GROUP")).toEqual([
      expect.stringMatching(/:1 names the block booking\. A native block uses the records/),
    ]);
  expect(inBlocks("apps/server/src/router.rs", "use crate::native_blocks::booking;")).toEqual([]);
  expect(blockProblems([{ file: "apps/server/src/router.rs", text: "" }])).toEqual([
    expect.stringMatching(/No native block was found/),
  ]);
});

test.each([
  "use crate::{native_blocks::leads, records};",
  "use crate :: native_blocks\n    :: r#leads;",
  "use super::leads as ours;",
  "fn a() -> usize { 1 + super::leads::count() }",
  "struct A(pub (crate::native_blocks::leads::Lead, u8));",
  "#[cfg(test)]\nmod tests {\n    use super::super::leads;\n}",
  // Somebody else offers it under its own name.
  "use crate::leads::Lead;",
  "use super::super::leads::Lead;",
  "use snowblocks_actions::leads as shared;",
  "const QUOTE: char = '\"'; use super::leads; const OTHER: char = '\"';",
  "/* /* */ */ use super::leads;",
])("a block may not write %j", (text) => {
  expect(inBlocks(booking, text)).toEqual([expect.stringMatching(/names the block leads/)]);
});

test.each([
  "use crate::native_blocks::{crm};",
  "use crate::native_blocks::{\n    crm,\n    booking::{self, slots},\n};",
  "use crate::native_blocks::*;",
  "use crate::native_blocks as all;",
  "use crate::{native_blocks as all, records};",
  "use crate::native_blocks::Lead;",
  "use super::*;",
  "use super as all;",
  "use super::{crm};",
  '#[path = "leads.rs"]\nmod ours;',
  'include!("leads.rs");',
])("a block may not hide what it uses with %j", (text) => {
  expect(inBlocks(booking, text)).toContainEqual(expect.stringMatching(/hides which block/));
});

test.each([
  "use crate::native_blocks::crm::{KINDS, Company};\nuse super::crm;",
  "use crate::{native_blocks::crm as base, records};",
  "use crate::records::{self as leads, *};\nuse super::super::records::Row;",
  "// use super::leads;\n/// [`crate::native_blocks::leads`]\n/* use super::leads; */ fn a<'a>() {}",
  'const A: &str = "super::leads"; const B: &str = r#"crate::native_blocks::"leads""#;',
  "pub(super) fn a() {}\npub(in crate::native_blocks) fn b() {}",
  "mod leads;\npub(crate) use self::leads::Row;\nfn a(leads: u8) { leads::b(); }",
  "mod slots {\n    use super::*;\n    use super::leads;\n}\nmod leads {}",
])("a block may write %j", (text) => {
  expect(inBlocks(booking, text)).toEqual([]);
});

test("up from a file inside a block is still inside it, and once more is not", () => {
  const says = (file: string, text: string) => inBlocks(`${server}/booking/${file}`, text);
  expect(says("http.rs", "use super::leads;\nuse super::*;")).toEqual([]);
  expect(says("http.rs", "use super::super::leads;")).toHaveLength(1);
  expect(says("mod.rs", "use super::leads;")).toHaveLength(1);
});

const kind = (name: string, table: string) =>
  `impl Kind for A {\n    fn name(&self) -> &'static str {\n        "${name}"\n    }\n\n` +
  `    fn table(&self) -> Table {\n        Table {\n            beside: &[Beside { row: "a" }],\n            name: "${table}",\n        }\n    }\n}`;
/** What the rule says to the records, beside a kind of the CRM and one of a second block. */
const inRecords = (text: string, file = "apps/server/src/records/save/steps.rs") =>
  recordProblems([
    { file: `${server}/crm/companies.rs`, text: kind("company", "companies") },
    { file: `${server}/booking/slots/mod.rs`, text: kind("meeting", "meetings") },
    { file: `${server}/booking/http.rs`, text: "" },
    { file, text },
  ]);

test.each([
  ['const A: &str = "SELECT FROM companies";', "companies"],
  ['"the_company_of"', "company"],
  ["struct MeetingRow;", "meeting"],
  ["fn meetings() {}", "meetings"],
  ["use crate::native_blocks::crm;", "native_blocks"],
  ["use crate::{\n    booking,\n};", "booking"],
  ["use super::super::super::crm::KINDS;", "crm"],
  ['"SELECT FROM crm_settings"', "crm_settings"],
  ['"SELECT FROM booking_types"', "booking_types"],
])("the records may not write %j", (text, name) => {
  expect(inRecords(`\n${text}`)).toEqual([expect.stringContaining(`steps.rs:`)]);
  expect(inRecords(text)[0]).toContain(` says ${name}. `);
  expect(inRecords(text, "apps/server/src/records.rs")).toHaveLength(1);
  expect(inRecords(text, "apps/server/src/router.rs")).toContainEqual(
    expect.stringMatching(/No file of the records/),
  );
});

test("the records may speak of kinds in a comment, and use words of their own", () => {
  for (const text of [
    "// Such as companies.\n/* A meeting */ use http::StatusCode;\nfn accompany() {}",
    // Their own modules, whatever a block and a file of it are called.
    "mod booking;\nuse super::booking::Asked;\nuse super::super::slots;",
  ])
    expect(inRecords(text), text).toEqual([]);
});

test("a kind that the check cannot find is a problem", () => {
  const records = { file: "apps/server/src/records.rs", text: "" };
  expect(recordProblems([records])).toEqual([expect.stringMatching(/No kind of record/)]);
  const whole = kind("deal", "deals");
  for (const text of [whole.replace('"deal"', "NAME"), whole.replace('"deals"', "TABLE")])
    expect(
      recordProblems([
        records,
        { file: `${server}/crm/companies.rs`, text: kind("company", "companies") },
        { file: `${server}/crm/deals.rs`, text },
      ]),
    ).toEqual([expect.stringMatching(/crm\/deals\.rs .* name/)]);
});

const lines = (count: number, line = "a();") => `${line}\n`.repeat(count);
/** What the limit says to a Rust file of the server. */
const long = (text: string, file = "apps/server/src/a.rs") => tooLong(sizeOf({ file, text }), {});

test("Rust may have 600 lines, and 1,000 with the tests at its end", () => {
  const atEnd = (count: number, gate = "#[cfg(test)]", mod = "mod") =>
    `${gate}\n#[expect(clippy::all)]\n${mod} tests {\n${lines(count)}}\n`;
  expect(long(lines(600))).toBeUndefined();
  expect(long(lines(601))).toMatch(/a\.rs has 601 lines of code and may have 600/);
  for (const gate of [
    "#[cfg(test)]",
    '#[cfg(all(test, target_os = "macos"))]',
    "#[cfg(all(unix, test))]",
  ])
    expect(long(lines(600) + atEnd(300, gate)), gate).toBeUndefined();
  for (const mod of ["pub mod", "pub(crate) mod"])
    expect(long(lines(600) + atEnd(300, undefined, mod)), mod).toBeUndefined();
  expect(long(lines(601) + atEnd(3))).toMatch(/has 601 lines .* 600 without the tests at its end/);
  expect(long(lines(500) + atEnd(600))).toMatch(/has 1104 lines .* may have 1000/);
  // What stands behind them is no test, and neither is a module with another gate.
  expect(long(lines(600) + atEnd(100) + "fn a() {}\n")).toMatch(/may have 600/);
  for (const gate of ["#[cfg(unix)]", "#[cfg(not(test))]", "#[cfg(any(test, unix))]"])
    expect(long(lines(600) + atEnd(100, gate)), gate).toMatch(/may have 600/);
  expect(long(lines(600) + atEnd(100) + atEnd(100))).toBeUndefined();
  for (const file of ["apps/server/src/database_tests/undo.rs", "apps/cli/tests/levels.rs"]) {
    expect(long(lines(1000), file)).toBeUndefined();
    expect(long(lines(1001), file)).toMatch(/may have 1000/);
  }
});
