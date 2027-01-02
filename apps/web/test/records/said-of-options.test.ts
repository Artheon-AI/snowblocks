import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { sayOption } from "../../src/features/native-blocks/crm/settings/said";
import type { RecordsOfPage } from "../../src/sync/records/records";
import type { ChangedOption } from "../../src/sync/records/types";

const records = {
  fields: () => [{ field: "own.a1", name: "Level" }],
  goneField: () => undefined,
} as unknown as RecordsOfPage;
const says = (change: Partial<ChangedOption>, count = 0, of: RecordsOfPage | undefined = records) =>
  renderToStaticMarkup(
    sayOption(
      of,
      { id: "one", list: "company.own.a1", name: "Top", what: "removed", fields: [], ...change },
      count,
    ),
  ).replace(/<[^>]+>/g, "");
const high = { id: "high", name: "High" };

test("the history says where the records of a removed option went, in every list", () => {
  expect(says({ to: high }, 250)).toBe(
    "removed the option Top of Level and gave its 250 companies High",
  );
  expect(says({ empty: true }, 1)).toBe(
    "removed the option Top of Level and left its 1 company without one",
  );
  expect(says({})).toBe("removed the option Top of Level");
  expect(says({ list: "industry", name: "Food", to: high }, 12)).toBe(
    "removed the industry Food and gave its 12 companies High",
  );
  // Contacts, companies and deals have the same sources.
  expect(says({ list: "source", name: "Fair", to: high }, 3)).toBe(
    "removed the source Fair and gave its 3 records High",
  );
  expect(says({ list: "stage", name: "Demo", to: high }, 2)).toBe(
    "removed the stage Demo and moved its 2 deals to High",
  );
  expect(says({ what: "restored", to: high }, 250)).toBe(
    "brought the option Top of Level back, with 250 companies from High",
  );
});

test("an option of a field that nobody knows any more has no key in its line", () => {
  const none = { fields: () => [], goneField: () => undefined } as unknown as RecordsOfPage;
  expect(says({ what: "added" }, 0, none)).toBe("added the option Top of a field that is gone");
  const fields = [{ field: "name", before: "Top", after: "Best" }] as ChangedOption["fields"];
  expect(says({ what: "edited", fields })).toBe("renamed the option Top of Level to Best");
});
