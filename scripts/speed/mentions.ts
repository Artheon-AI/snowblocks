import { randomUUID } from "node:crypto";

import { ask, measure, save, type Context } from "./asking.ts";

/** Ask before erasing. One name occurs in a few places, one throughout the fill,
 * and one has no three letters together. Include all three in the large request. */
export async function mentions(owner: Context, sql: (text: string) => string) {
  const ordinary = randomUUID();
  const address = randomUUID();
  const common = randomUUID();
  const short = randomUUID();
  const company = randomUUID();
  const workspace = String(owner.workspace["workspace_id"]);
  const others = sql(`SELECT id FROM contacts WHERE workspace_id='${workspace}'
    AND trashed_at IS NULL ORDER BY id DESC LIMIT 496`).split("\n");
  if (others.length !== 496) throw new Error("Too few contacts.");
  const everyone = [ordinary, common, short, address, ...others];
  const contact = (id: string, first: string, last: string) => ({
    kind: "contact",
    id,
    add: { first_name: first, last_name: last },
  });
  await save(owner, [
    contact(ordinary, "Petra", "Holm"),
    contact(common, "The", "Contract"),
    contact(short, "Li", "Wu"),
    {
      kind: "contact",
      id: address,
      add: { emails: ["visitor@hill.example"], phones: ["+420777123456"], companies: [] },
    },
    { kind: "task", add: { title: "Call +420 777 123 456" } },
    { kind: "note", add: { text: "[Email](mailto:visitor%40hill.example)" } },
    { kind: "company", id: company, add: { name: "Hill Works" } },
    ...Array.from({ length: 3 }, () => ({
      kind: "task",
      add: { title: "Call Petra Holm and Li Wu" },
    })),
  ]);
  await save(
    owner,
    everyone.map((id) => ({ kind: "contact", id, trash: true })),
  );
  await save(owner, [{ kind: "company", id: company, trash: true }]);
  console.log("Before erasing, with nobody else at work.");
  let met = true;
  for (const [what, ids] of [
    ["An ordinary name", [ordinary]],
    ["Two common words", [common]],
    ["Two short words", [short]],
    ["Email and phone without a name", [address]],
    ["500 contacts", everyone],
    ["A company", [company]],
  ] as const) {
    const read = () => ask<{ elsewhere: { count: number } }>(owner, "records/mentions", { ids });
    const answer = await read();
    if (ids[0] === address && answer.elsewhere.count < 2)
      throw new Error("Missing contact details.");
    console.log(`  ${what}: ${String(answer.elsewhere.count)} passages elsewhere.`);
    if (!(await measure(what, ids.length === 1 ? 1000 : 3000, read))) met = false;
  }
  return met;
}
