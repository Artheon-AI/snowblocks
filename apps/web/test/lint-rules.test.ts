import path from "node:path";

import { expect, test } from "vitest";

import rules from "../../../scripts/lint-rules";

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
