import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { linesOfCode, needless, tooLong } from "../../../scripts/file-length";
import rules, { nativeBlocks, recordKinds } from "../../../scripts/lint-rules";

const src = path.resolve(import.meta.dirname, "../src");
/** What the rule says about this import in this file. */
function says(file: string, wanted: string) {
  let said: string | undefined;
  rules.rules["imports-go-down"]
    .create({
      filename: path.join(src, file),
      report: ({ message }) => (said = message),
    })
    .ImportDeclaration({ type: "ImportDeclaration", source: { type: "Literal", value: wanted } });
  return said;
}

test("the engine knows no kind, and a block no other block", () => {
  expect(says("sync/records/store.ts", "@/features/native-blocks/crm/contacts")).toMatch(
    /may not import/,
  );
  expect(says("features/native-blocks/crm/table.tsx", "@/features/blocks/use-blocks")).toMatch(
    /do not know/,
  );
  expect(says("features/blocks/use-blocks.ts", "@/features/native-blocks/crm/contacts")).toMatch(
    /do not know/,
  );
  expect(says("features/records/source.tsx", "@/features/native-blocks/crm/kinds")).toMatch(
    /know no block/,
  );
  expect(says("features/native-blocks/crm/table.tsx", "@/features/records/source")).toBeUndefined();
  expect(
    says("features/native-blocks/crm/table.tsx", "@/sync/records/use-records"),
  ).toBeUndefined();
  expect(says("features/shell/station.tsx", "@/features/native-blocks/crm/table")).toBeUndefined();
});

test("a native block that nobody named is one by its folder", () => {
  const booking = "features/native-blocks/booking/page.tsx";
  for (const wanted of [
    "@/features/native-blocks/crm/kinds",
    "@/features/native-blocks/crm",
    "@/features/native-blocks",
    "@/features/native-blocks/leads.ts",
    "@/lib/../features/native-blocks/crm/kinds",
    "./../crm/kinds",
    "@/features/blocks",
  ])
    expect(says(booking, wanted), wanted).toMatch(/do not know each other/);
  expect(says(booking, "..")).toMatch(/Write @\//);
  expect(says("features/native-blocks/crm/page.tsx", `@/${booking}`)).toMatch(/do not know/);
  expect(says("features/native-blocks/index.ts", "./crm/kinds")).toMatch(/do not know/);
  for (const wanted of ["./slots/day", "@/features/native-blocks/booking/slots", "@/lib/api"])
    expect(says(booking, wanted), wanted).toBeUndefined();
});

test("only the shell imports a native block", () => {
  const wanted = "@/features/native-blocks/booking/page";
  for (const file of ["features/team/queries.ts", "app/gate.tsx", "routes/index.tsx", "main.tsx"])
    expect(says(file, wanted), file).toMatch(/Only the shell imports a native block/);
  expect(says("features/shell/station.tsx", wanted)).toBeUndefined();
  expect(says("features/shell/deep/station.tsx", wanted)).toBeUndefined();
});

test("an import is found in every form", () => {
  const from = path.join(src, "features/team/queries.ts");
  const said: string[] = [];
  const visit = rules.rules["imports-go-down"].create({
    filename: from,
    report: ({ message }) => said.push(message),
  });
  const wanted = "@/features/native-blocks/crm/kinds";
  const source = { type: "Literal", value: wanted };
  const template = (...cooked: string[]) => ({
    type: "TemplateLiteral",
    quasis: cooked.map((text) => ({ value: { cooked: text } })),
  });
  visit.ImportDeclaration({ type: "ImportDeclaration", source });
  visit.ExportNamedDeclaration({ type: "ExportNamedDeclaration", source });
  visit.ExportAllDeclaration({ type: "ExportAllDeclaration", source });
  visit.TSImportType({ type: "TSImportType", source });
  visit.ImportExpression({ type: "ImportExpression", source });
  visit.ImportExpression({ type: "ImportExpression", source: template(wanted) });
  visit.ImportExpression({
    type: "ImportExpression",
    source: template("@/features/native-blocks/crm"),
  });
  expect(said).toHaveLength(7);
  for (const message of said) expect(message).toMatch(/Only the shell/);
  visit.ExportNamedDeclaration({ type: "ExportNamedDeclaration", source: null });
  visit.ImportExpression({ type: "ImportExpression", source: template("@/lib/api") });
  expect(said).toHaveLength(7);
  // What a value brings is not to be seen, wherever it stands.
  for (const hidden of [
    { type: "Identifier" },
    template("", "/kinds"),
    template("./", ""),
    template("@/features/native-blocks/", "/kinds"),
  ]) {
    visit.ImportExpression({ type: "ImportExpression", source: hidden });
    expect(said.pop()).toMatch(/Write out/);
  }
  expect(said).toHaveLength(7);
});

test("a place without a folder for a block is a problem", () => {
  expect(nativeBlocks(path.join(src, "features/native-blocks"))).toContain("crm");
  const place = mkdtempSync(path.join(tmpdir(), "native-blocks-"));
  try {
    writeFileSync(path.join(place, "index.ts"), "");
    expect(() => nativeBlocks(place)).toThrow(/No native block was found/);
  } finally {
    rmSync(place, { recursive: true });
  }
  expect(() => nativeBlocks(place)).toThrow(/No native block was found/);
});

const lines = (count: number) => "a();\n".repeat(count);

test("a file of the web client that is too long says what to do", () => {
  function says(count: number) {
    const said: string[] = [];
    rules.rules["file-length"]
      .create({
        filename: path.join(src, "features/tabs/tabs.tsx"),
        sourceCode: { text: lines(count) },
        report: ({ message }) => said.push(message),
      })
      .Program({ type: "Program" });
    return said;
  }
  expect(says(500)).toEqual([]);
  expect(says(501)).toEqual([
    "apps/web/src/features/tabs/tabs.tsx has 501 lines of code and may have 500. " +
      "Split it where its parts are separate things, each with a name that says what it is. " +
      "If it is one thing, write it into the exceptions in scripts/file-length.ts and say why.",
  ]);
});

test("nobody asks for a kind of record by its name", () => {
  const said: string[] = [];
  const visit = rules.rules["ask-no-kind-by-name"].create({
    filename: path.join(src, "features/records/erase.tsx"),
    report: ({ message }) => said.push(message),
  });
  const node = (value: string) => ({ type: "Literal", value });
  const kind = { type: "Identifier", name: "kind" };
  const compare = (operator: string, left: object, right: object) =>
    visit.BinaryExpression({ type: "BinaryExpression", operator, left, right } as never);
  for (const operator of ["===", "!==", "==", "!="]) compare(operator, kind, node("contact"));
  compare("===", node("company"), kind);
  visit.SwitchCase({ type: "SwitchCase", test: node("company") });
  expect(said).toHaveLength(6);
  expect(said[0]).toMatch(/every kind but "contact".*recordKinds/);
  compare("===", kind, node("changes"));
  compare("+", kind, node("contact"));
  visit.SwitchCase({ type: "SwitchCase", test: null });
  expect(said).toHaveLength(6);
});

test("the kinds of records are those that have a page", () => {
  expect(recordKinds('recordPages = {\n  company: "a",\n  "deal": "b",\n} as const')).toEqual([
    ...["company", "deal"],
  ]);
  expect(() => recordKinds("const pages = {}")).toThrow(/No kind of record/);
});

test("blank lines and lines that are only a comment do not count", () => {
  const text =
    "a();\n\n  // b\n/* c\n c */\n  {/* d */}\n/** e */ e();\nf(); // f\n * g;\n\t\n/* h */ // h\n";
  expect(linesOfCode(text)).toBe(4);
  // It opens no comment, or nothing would count from there on.
  expect(linesOfCode("const glob = `\n/*.ts\n`;\na();")).toBe(4);
});

test("tests and scripts may have 1,000 lines, and other TypeScript 500", () => {
  const most = (file: string) => /may have (\d+)/.exec(tooLong({ file, all: 2000 }, {})!)![1];
  for (const file of [
    "apps/web/test/instance.mts",
    "apps/web/test/native-blocks/crm/in-crm.tsx",
    "packages/api-client/test/health.test.ts",
    "scripts/release/test.ts",
  ])
    expect(most(file), file).toBe("1000");
  for (const file of [
    "apps/web/src/sync/test/a.ts",
    "packages/api-client/src/index.ts",
    "apps/web/vite.config.ts",
    "apps/web/src/a.test.ts",
  ])
    expect(most(file), file).toBe("500");
});

test("an exception has a reason and room for 50 lines, and goes when nobody needs it", () => {
  const file = "apps/web/src/a.ts";
  const known = { [file]: { lines: 600, why: "It is one thing." } };
  expect(tooLong({ file, all: 600 }, known)).toBeUndefined();
  expect(tooLong({ file, all: 601 }, known)).toMatch(/601 lines of code and may have 600/);
  expect(needless([{ file, all: 550 }], known)).toEqual([]);
  expect(needless([{ file, all: 549 }], known)).toEqual([expect.stringMatching(/at most 599/)]);
  expect(needless([{ file, all: 500 }], known)).toEqual([expect.stringMatching(/fits the limit/)]);
  expect(needless([], known)).toEqual([expect.stringMatching(/no such file/)]);
  expect(needless([{ file, all: 600 }], { [file]: { lines: 600, why: " " } })).toEqual([
    expect.stringMatching(/Say why/),
  ]);
});
