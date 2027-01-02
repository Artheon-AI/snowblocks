import { ask, at, host, save, type Context } from "./asking.ts";
import { earlier } from "./own-before.ts";
import { add, fillOwn, fillHundred, type Sql } from "./own-data.ts";

type Field = { field: string; name: string; options?: { id: string }[]; filled?: number };
type Description = { fields: Field[]; records?: number };
type Page = {
  count: number;
  next?: string;
  records: ({ id: string } & Record<string, unknown>)[];
  groups?: { count: number }[];
};
type Test = { name: string; limit: number; work: () => Promise<unknown> };
const describe = (who: Context, kind: string, more: object = {}) =>
  ask<Description>(who, "records/fields", { kind, ...more });
const get = (fields: Field[], name: string) => fields.find((f) => f.name === name)!;

async function lists(who: Context) {
  const { fields } = await describe(who, "contact");
  const company = (await describe(who, "company")).fields;
  if (get(fields, "choice 50").options?.length !== 250) throw Error("Expected 250 options.");
  const tests: Test[] = [];
  const page = (body: object) =>
    ask<Page>(who, "records/list", { kind: "contact", limit: 50, ...body });
  const list = (name: string, body: object, limit = 100) => {
    tests.push({
      name,
      limit,
      work: async () => {
        const p = await page(body);
        const length = "group" in body ? p.groups?.length : p.records.length;
        if (!p.count || !length || (!("group" in body) && length !== 50))
          throw Error(`Incomplete page for ${name}.`);
      },
    });
  };
  const choice = (name: string, of = fields) => ({
    field: get(of, name).field,
    is: "is",
    value: get(of, name).options![0]!.id,
  });
  for (const pct of [90, 2]) {
    const field = (type: string) => get(fields, `${type} ${String(pct)}`).field;
    const plan = choice(`choice ${String(pct)}`);
    const num = { field: field("number"), is: "more_than", value: 500 };
    const day = { field: field("date"), is: "after", value: "2024-01-01" };
    const text = { field: field("text"), is: "contains", value: "oak" };
    const tags = choice(`several ${String(pct)}`);
    for (const [name, condition] of Object.entries({
      choice: plan,
      number: num,
      day,
      text,
      several: tags,
    })) {
      list(`Filter ${name} ${String(pct)}%`, { where: [condition] });
    }
    if (pct === 90) {
      list("Three conditions", { where: [plan, num, day] });
      list("Text and choice", { where: [text, plan] });
      list("By text then number", { sort: [{ field: text.field }, { field: num.field }] });
    }
    for (const type of ["number", "text", "date", "choice"]) {
      const sort = [{ field: field(type) }];
      const { next } = await page({ sort });
      if (!next) throw Error("Missing cursor.");
      list(`By ${type} ${String(pct)}%`, { sort });
      list(`Next ${type} ${String(pct)}%`, { sort, cursor: next });
    }
    list(`Group and sum ${String(pct)}%`, { group: plan.field, sum: [num.field] });
    const tier = choice(`choice ${String(pct)}`, company);
    list(`Company choice ${String(pct)}%`, {
      where: [{ ...tier, field: "company." + tier.field }],
    });
    list(`Contact choice on deals ${String(pct)}%`, {
      kind: "deal",
      where: [{ ...plan, field: "contacts." + plan.field }],
    });
  }
  const seats = "company." + get(company, "number 90").field;
  list("By employees", { sort: [{ field: "company.employees" }] });
  list("By company number", { sort: [{ field: seats }] });
  list("Company choice and sum", {
    group: "company." + get(company, "choice 90").field,
    sum: [get(fields, "number 90").field],
  });
  list("Company headings", { group: "main_company" });
  list("Search shown text", { search: "oak", shown: ["name", get(fields, "text 90").field] }, 150);
  tests.push({
    name: "Fields with 250 options",
    limit: Infinity,
    work: () => describe(who, "contact"),
  });
  const r = (await page({})).records[0]!;
  const field = get(fields, "number 90").field;
  let saw = r[field] ?? null;
  tests.push({
    name: "Edit",
    limit: 50,
    work: async () => {
      const want = saw === 777 ? 778 : 777;
      const reply = await save<{ records: { replaced: { field: string; after: unknown }[] }[] }>(
        who,
        [{ kind: "contact", id: r.id, edit: [{ field, saw, want }] }],
      );
      if (
        !reply.records[0]?.replaced.some(
          (change) => change.field === field && change.after === want,
        )
      )
        throw Error("The edit was not saved.");
      saw = want;
    },
  });
  return tests;
}

async function importing(who: Context, person: string): Promise<Test> {
  const made = await add(who, "contact", "Plan", "choice", 4);
  const number = await add(who, "contact", "Score", "number");
  const date = await add(who, "contact", "Since", "date");
  const text = await add(who, "contact", "Remark", "text");
  const trainer = await add(who, "contact", "Trainer", "person");
  const options = (await describe(who, "contact")).fields.find((f) => f.field === made)!.options!;
  let at = 0;
  return {
    name: "Import 500",
    limit: Infinity,
    work: async () => {
      const batch = Array.from({ length: 500 }, () => {
        const n = ++at;
        return {
          kind: "contact",
          add: {
            first_name: "Nora",
            last_name: `Lind ${n}`,
            emails: [`i${n}@company${n % 2000}.example`],
            phones: [`+420${601000000 + n}`],
            location: "Oslo",
            [made]: options[n % 4]!.id,
            [number]: n % 1000,
            [date]: `202${n % 7}-0${1 + (n % 9)}-11`,
            [text]: `oak ${n % 9999}`,
            [trainer]: person,
          },
        };
      });
      const reply = await save<{ records: object[] }>(who, batch);
      if (reply.records.length !== 500) throw Error("Incomplete import");
    },
  };
}

// Little-used fields beyond the last typed column need the same counts.
async function counts(who: Context, sql: Sql): Promise<Test> {
  const expected = await fillHundred(who, sql);
  return {
    name: "Counts for 100 fields",
    limit: Infinity,
    work: async () => {
      const { fields, records } = await describe(who, "contact", { counts: true });
      const counted = fields.filter((f) => f.filled !== undefined);
      if (
        records !== 100_000 ||
        counted.length !== 100 ||
        !expected ||
        get(fields, "Extra 100").filled !== expected ||
        !get(fields, "number 90").filled
      )
        throw Error("Wrong field counts.");
    },
  };
}

async function measure(tests: Test[]) {
  const rows = new Map<Test, string[]>();
  let met = true;
  for (const direction of ["Forward", "Reverse"]) {
    console.log(`${direction}, 200 answers each. Milliseconds for the middle and the 190th.`);
    for (const test of direction === "Forward" ? tests : tests.toReversed()) {
      const { name, work, limit } = test;
      const before = host();
      const ms = [];
      for (let i = 0; i < 200; i++) {
        const start = performance.now();
        await work();
        ms.push(performance.now() - start);
      }
      const p95 = at(ms, 0.95);
      const result = `${at(ms, 0.5).toFixed(1)} / ${p95.toFixed(1)}${p95 > limit ? " OVER" : ""}`;
      console.log(`  ${name.padEnd(30)} ${result.padEnd(22)}  Load ${before} to ${host()}`);
      rows.set(test, [...(rows.get(test) ?? []), result]);
      if (p95 > limit) met = false;
    }
  }
  console.log("Earlier figures from ADR 30. Each pair is the middle and 190th of 200 in ms.");
  console.log(
    "  Request                          Limit   Earlier forward, reverse       Forward                 Reverse",
  );
  for (const [{ name, limit }, values] of rows) {
    const allowed = Number.isFinite(limit) ? String(limit) : "–";
    console.log(
      `  ${name.padEnd(30)} ${allowed.padStart(5)}   ${(earlier[name] ?? "–").padEnd(29)}  ${values[0]!.padEnd(22)}  ${values[1]!}`,
    );
  }
  return met;
}

export async function ownFields(
  owner: Context,
  who: Context,
  importer: Context,
  people: string[],
  sql: Sql,
) {
  await fillOwn(owner, people, sql);
  for (let i = 0; i < 20; i++) await describe(who, "contact");
  const met = await measure(await lists(who));
  // Changing the number of fields and importing 200,000 records would change the lists above.
  await measure([await counts(owner, sql)]);
  await measure([await importing(importer, people[0]!)]);
  return met;
}
