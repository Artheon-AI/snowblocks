import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import type { Machine } from "./machine.ts";
import { visit } from "./visit.ts";

type Context = { workspace_id: unknown };
type Saved = { id: string; content: string };

const path = (workspace: Context) => `/api/workspaces/${String(workspace.workspace_id)}`;

/** A different file on every call, through the same two requests as the app. */
export async function addsFile(machine: Machine, cookie: string, workspace: Context) {
  const body = { offer: randomUUID() };
  const sent = await visit(machine, `${path(workspace)}/files/upload`, {
    cookie,
    body,
    upload: workspace,
  });
  assert.equal(sent.status, 200, sent.text);
  const records = [{ kind: "file", upload: sent.json()["upload"], add: { name: "offer.json" } }];
  const saved = await visit(machine, `${path(workspace)}/records/save`, {
    cookie,
    body: { workspace, operation_id: randomUUID(), records },
  });
  assert.equal(saved.status, 200, saved.text);
  const { id } = (saved.json() as { records: { id: string }[] }).records[0]!;
  // The here document of visit ends the file with a newline.
  const file = { id, content: JSON.stringify(body) + "\n" };
  await readsFile(machine, cookie, workspace, file);
  return file;
}

export async function readsFile(machine: Machine, cookie: string, workspace: Context, file: Saved) {
  const answer = await visit(machine, `${path(workspace)}/files/download`, {
    cookie,
    body: { workspace, id: file.id },
  });
  assert.equal(answer.status, 200, answer.text);
  assert(answer.text.endsWith("\n" + file.content), answer.text);
}
