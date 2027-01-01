import { randomBytes } from "node:crypto";

// How `just speed` asks the server that it measures, and how it says what that took.

/** The server that this run started. */
export const server = { address: "" };

type Headers = Record<string, string>;
export type Context = { workspace: Record<string, unknown>; headers: Headers };

async function post(where: string, body: unknown, headers: Headers) {
  const answer = await fetch(`${server.address}/api/${where}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${where}: ${String(answer.status)} ${text.slice(0, 500)}`);
  return (text ? JSON.parse(text) : undefined) as unknown;
}

/** Something of the workspace of this person, such as `records/list` or `crm/pipeline`. */
export const ask = <Answer>(who: Context, what: string, more: object) =>
  post(
    `workspaces/${String(who.workspace["workspace_id"])}/${what}`,
    { workspace: who.workspace, ...more },
    who.headers,
  ) as Promise<Answer>;

export const save = <Answer>(who: Context, records: object[], more: object = {}) =>
  ask<Answer>(who, "records/save", {
    operation_id: randomBytes(16).toString("hex"),
    records,
    ...more,
  });

/** Nearest rank for a limit, so the nineteenth of twenty counts. */
export function at(all: number[], share: number) {
  const values = all.toSorted((a, b) => a - b);
  const rank = Math.ceil(values.length * share);
  if (share === 0.5 && values.length % 2 === 0) return (values[rank - 1]! + values[rank]!) / 2;
  return values[rank - 1] ?? NaN;
}
export const round = (ms: number) => ms.toFixed(ms < 10 ? 1 : 0).padStart(6);
export const pick = <T>(all: T[]) => all[Math.floor(Math.random() * all.length)]!;
