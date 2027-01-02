import { randomUUID } from "node:crypto";

import { ask, type Context } from "./asking.ts";

export type Sql = (input: string) => string;

export async function add(who: Context, kind: string, name: string, type: string, n = 0) {
  const options = Array.from({ length: n }, (_, i) => ({ name: `Option ${String(i + 1)}` }));
  const answer = await ask<{ field: { key: string } }>(who, "records/fields/change", {
    kind,
    operation_id: randomUUID(),
    add: { name, type, options },
  });
  return answer.field.key;
}

const types = ["choice", "number", "date", "text", "person", "several"] as const;

/** Use a different part of the hash for whether a record has a value and which one. */
function value(
  type: (typeof types)[number],
  hash: string,
  options: string,
  n: number,
  people: string[],
) {
  const at = `(${hash}/100)`;
  switch (type) {
    case "choice":
      return `(${options})[1 + ${at} % ${String(n)}]`;
    case "number":
      return `(${at} % 1000)`;
    case "date":
      return `(date '2021-01-01' + (${at} % 2000)::int)`;
    case "text":
      return `(ARRAY['oak','mill','harbor','field','ridge'])[1 + ${at} % 5] || ' ' || (${at} % 9770)`;
    case "person":
      return `(ARRAY['${people.join("','")}'])[1 + ${at} % 8]`;
    case "several": {
      const first = `(1 + ${at} % 6)`;
      return `(${options})[${first}:${first} + ${hash}/700 % 3]`;
    }
  }
}

/** Two smaller teams share the tables. The planner must allow for other workspaces. */
function otherTeams(sql: Sql, workspace: string, owner: string) {
  for (const suffix of ["A", "B"]) {
    const other = sql(`WITH made AS (
        INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        VALUES ('Other ${suffix}','${owner}','other-${suffix}',false) RETURNING id)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT id,'${owner}','owner' FROM made RETURNING workspace_id`);
    sql(`INSERT INTO companies (workspace_id,id,version,name,status,added_by,search)
        SELECT '${other}',id,version,name,status,added_by,search FROM companies
        WHERE workspace_id='${workspace}' ORDER BY id LIMIT 6000;
      INSERT INTO contacts (workspace_id,id,version,first_name,last_name,status,added_by,search,main_company)
        SELECT '${other}',c.id,c.version,c.first_name,c.last_name,c.status,c.added_by,c.search,m.id
        FROM contacts c LEFT JOIN companies m ON m.workspace_id='${other}' AND m.id=c.main_company
        WHERE c.workspace_id='${workspace}' ORDER BY c.id LIMIT 30000;`);
  }
}

/** The team creates the fields. Fill their values together so the usual triggers write the copy. */
export async function fillOwn(who: Context, people: string[], sql: Sql) {
  const workspace = String(who.workspace["workspace_id"]);
  otherTeams(sql, workspace, people[0]!);
  for (const [kind, table] of Object.entries({
    contact: "contacts",
    company: "companies",
    deal: "deals",
  })) {
    const values: string[] = [];
    for (const pct of [90, 50, 2]) {
      for (const type of types) {
        const choices = kind === "contact" && pct === 50 ? 250 : 4;
        const n = type === "choice" ? choices : type === "several" ? 8 : 0;
        const key = await add(who, kind, `${type} ${String(pct)}`, type, n);
        const hash = `(hashtextextended(id::text,${String(values.length)}) & 2147483647)`;
        const options = `ARRAY(SELECT id FROM record_options WHERE workspace_id='${workspace}'
          AND list='${kind}.${key}' ORDER BY place)`;
        const expression = value(type, hash, options, n, people);
        values.push(
          `'${key.slice(4)}', CASE WHEN ${hash} % 100 < ${String(pct)} THEN ${expression} END`,
        );
      }
    }
    // Remove old versions, then restore the visibility map that index-only scans need.
    const count =
      sql(`UPDATE ${table} SET own=jsonb_strip_nulls(jsonb_build_object(${values.join(",")}))
        WHERE workspace_id='${workspace}';
      VACUUM FULL ${table}, typed_${table};
      VACUUM ANALYZE ${table}, typed_${table};
      SELECT count(*) FROM typed_${table} WHERE workspace_id='${workspace}' AND trashed_at IS NULL;`);
    console.log(`${count} ${table} with 18 fields of the team, filled to 90%, 50% and 2%.`);
  }
}

/** Fill the remaining fields sparsely, including ones with no typed column left. */
export async function fillHundred(who: Context, sql: Sql) {
  const keys: string[] = [];
  for (let i = 19; i <= 100; i++) {
    const key = await add(who, "contact", `Extra ${String(i)}`, "number");
    keys.push(key.slice(4));
  }
  const workspace = String(who.workspace["workspace_id"]);
  sql(`UPDATE contacts c SET own = own || coalesce((
        SELECT jsonb_object_agg(f.key, f.n)
        FROM unnest(ARRAY['${keys.join("','")}']) WITH ORDINALITY AS f(key,n)
        WHERE (hashtextextended(c.id::text, 100 + f.n) & 2147483647) % 100 < 2
      ), '{}') WHERE c.workspace_id='${workspace}';
      VACUUM FULL contacts, typed_contacts;
      VACUUM ANALYZE contacts, typed_contacts;`);
  return Number(
    sql(`SELECT count(*) FROM contacts WHERE workspace_id='${workspace}'
        AND trashed_at IS NULL AND own ? '${keys.at(-1)!}'`),
  );
}
