import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import type { Machine } from "./machine.ts";
import { visit } from "./visit.ts";

// Contacts need what PostgreSQL brings beside itself: the order of ICU and two extensions. So each
// server that was set up has to save some and list them.

type Context = { workspace_id: unknown };

/** The names in the order of the list. */
export async function contacts(machine: Machine, cookie: string, workspace: Context) {
  const path = `/api/workspaces/${String(workspace.workspace_id)}/records/list`;
  const list = await visit(machine, path, { body: { workspace, kind: "contact" }, cookie });
  assert.equal(list.status, 200, list.text);
  const { records } = list.json() as { records: { name: string }[] };
  return records.map(({ name }) => name);
}

export async function savesContacts(machine: Machine, cookie: string, workspace: Context) {
  const path = `/api/workspaces/${String(workspace.workspace_id)}/records/save`;
  const records = ["Carter", "Čapek", "Capek"].map((last_name) => ({
    kind: "contact",
    add: { last_name },
  }));
  const body = { workspace, operation_id: randomUUID(), records };
  const saved = await visit(machine, path, { body, cookie });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(await contacts(machine, cookie, workspace), ["Capek", "Čapek", "Carter"]);
}
