import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import type { Browser } from "playwright";

import { crm, visit } from "./blocks.mts";
import { capture } from "./station.mts";
import { build, launch, stopPreviews, webOrigin, workspacePassword } from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Whose client made a request, without naming anyone. */
type Client = "owner" | "member" | "outsider";
type Step =
  | "set-up"
  | "add"
  | "rename"
  | "reload"
  | "deny"
  | "restart"
  | "reload-after-restart"
  | "deny-after-restart"
  | "other-workspace";
type Request = {
  step: Step;
  client: Client;
  /** IDs start again at 1 when the server restarts, so this counts its runs. */
  server: number;
  request_id: string | null;
  operation: string;
  status: number;
  error?: string;
};
/** Printed as one line of JSON. Holds no names, addresses, IDs of records, tokens or cookies. */
export type Report = {
  check: "rename";
  outcome: "passed" | "failed";
  build: ReturnType<typeof build>;
  /** Where it failed, how, and what the server logged about the last request. */
  failed?: { step: Step; reason: string; at: string | null; log: string[] };
  requests: Request[];
};
type Send = (request: globalThis.Request) => Promise<Response>;
type Setup = { url: string; origin: string; instance_id: string };

const uuids = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const renamed = "Sales CRM";

/**
 * Alex renames a block. Cam sees it in a browser after a reload and again after
 * the server restarts. Bea, who works elsewhere, is refused with the exact IDs,
 * and the other workspace stays as it was. Starts on an empty database.
 */
export async function rename(
  database: Postgres,
  browser: Browser,
  {
    workspace = "North",
    destination = crm.destination,
    prepare,
    connect,
    webPort,
  }: {
    /** The workspace whose block is renamed, and which Bea must not reach. */
    workspace?: "North" | "South";
    /** Where the renamed block must lead. */
    destination?: string;
    /** Change the seeded data before the journey starts. */
    prepare?: (database: Postgres) => void;
    /** Sign Alex in on another client. Without it Alex uses a browser session. */
    connect?: (setup: Setup) => Promise<Send>;
    webPort?: number;
  } = {},
): Promise<Report> {
  const requests: Request[] = [];
  let step: Step = "set-up";
  let server = 1;
  let running: Awaited<ReturnType<typeof launch>> | undefined;
  let page: Awaited<ReturnType<typeof visit>>["page"] | undefined;
  let logs = "";

  async function record(client: Client, method: string, url: string, response: Response) {
    const error = response.ok
      ? undefined
      : ((await response.json().catch(() => null)) as { error?: string } | null)?.error;
    requests.push({
      step,
      client,
      server,
      request_id: response.headers.get("x-request-id"),
      operation: `${method} ${new URL(url).pathname.replaceAll(uuids, "{id}")}`,
      status: response.status,
      ...(error && { error }),
    });
  }
  const client = (name: Client, url: string, send: Send): SnowblocksApiClient =>
    createClientWith(url, async (request) => {
      const response = await send(request);
      await record(name, request.method, request.url, response.clone());
      return response;
    });
  const session =
    (url: string, cookie: string): Send =>
    (request) => {
      const headers = new Headers(request.headers);
      headers.set("cookie", cookie);
      headers.set("origin", url);
      return fetch(new Request(request, { headers }));
    };

  try {
    const seeded = await seedTeam(database, "rename-" + crypto.randomUUID(), webPort);
    running = seeded.running;
    prepare?.(database);
    const { url, port } = running;
    const { instance_id } = seeded;
    const origin = await webOrigin("127.0.0.1", url, webPort);
    const alex = await signIn(url, instance_id, "alex");
    const bea = await signIn(url, instance_id, "bea");
    const place = await alex.enter(workspace);
    const elsewhere = await alex.enter(workspace === "North" ? "South" : "North");
    const { workspace_id } = place.context;
    const send = (await connect?.({ url, origin, instance_id })) ?? session(url, alex.cookie);
    const owner = client("owner", url, send);
    const outsider = client("outsider", url, session(url, bea.cookie));

    const list = async ({ context }: typeof place) => {
      const path = { workspace_id: context.workspace_id };
      const { data } = await owner.POST("/api/workspaces/{workspace_id}/blocks", {
        params: { path },
        body: context,
      });
      assert(data);
      return data;
    };
    const save = async ({ context }: typeof place) => {
      const path = { workspace_id: context.workspace_id };
      const { data } = await owner.POST("/api/workspaces/{workspace_id}/blocks/add", {
        params: { path },
        body: { workspace: context, operation_id: crypto.randomUUID(), ...crm, paint: "blue" },
      });
      assert(data && "block" in data);
      return data.block;
    };

    step = "add";
    const block = await save(place);
    await save(elsewhere);
    const untouched = await list(elsewhere);
    const member = await visit(
      browser,
      `${origin}/instances/${instance_id}/workspaces/${workspace_id}?page=block-${block.block_id}`,
      workspace,
      "cam",
      { width: 1200, height: 768 },
    );
    page = member.page;
    page.on("response", (response) => {
      if (!response.url().endsWith("/blocks")) return;
      const init = { status: response.status(), headers: response.headers() };
      const request = response.request();
      void record("member", request.method(), response.url(), new Response(null, init));
    });
    await member.heading(crm.name);

    step = "rename";
    const params = { path: { workspace_id } };
    const change = {
      block_id: block.block_id,
      version: block.version,
      set: { name: renamed },
    };
    const { data } = await owner.POST("/api/workspaces/{workspace_id}/blocks/edit", {
      params,
      body: { workspace: place.context, operation_id: crypto.randomUUID(), ...change },
    });
    assert(data && "block" in data);
    assert.equal(data.block.name, renamed);
    const after = await list(place);

    const reload = async () => {
      await member.page.reload();
      await member.heading(renamed);
      await member.tile(renamed).waitFor();
      assert.equal(await member.tile(crm.name).count(), 0);
      const link = member.page.getByRole("link", { name: "Open " + renamed });
      assert.equal(await link.getAttribute("href"), destination);
      await member.page.getByText(destination, { exact: true }).waitFor({ timeout: 2000 });
    };
    const deny = async () => {
      const directory = await outsider.POST("/api/workspaces", { body: bea.actor });
      assert(directory.data);
      // Alex's own membership, and every one that Bea has.
      const memberships = [place.workspace, ...directory.data.workspaces];
      for (const { membership_id } of memberships) {
        const context = { actor: bea.actor, workspace_id, membership_id };
        const read = await outsider.POST("/api/workspaces/{workspace_id}/blocks", {
          params,
          body: context,
        });
        const write = await outsider.POST("/api/workspaces/{workspace_id}/blocks/edit", {
          params,
          body: {
            workspace: context,
            operation_id: crypto.randomUUID(),
            ...change,
            version: after.position,
            set: { name: "Taken" },
          },
        });
        for (const { response, error } of [read, write]) {
          assert.equal(response.status, 403);
          assert.deepEqual(error, { error: "forbidden" });
        }
      }
      assert(!directory.data.workspaces.some((w) => w.workspace_id === workspace_id));
      assert.deepEqual(await list(place), after);
    };

    step = "reload";
    await reload();
    step = "deny";
    await deny();
    step = "restart";
    await running.stop();
    logs = running.logs();
    // Keep the address, as a person's own instance would.
    running = await launch(database, port, undefined, webPort);
    server++;
    step = "reload-after-restart";
    await reload();
    step = "deny-after-restart";
    await deny();
    step = "other-workspace";
    assert.deepEqual(await list(elsewhere), untouched);
    return { check: "rename", outcome: "passed", build: build(), requests };
  } catch (error) {
    if (page) await capture(page, "rename-failed").catch(() => {});
    // The message may quote names and addresses, so only its kind is kept.
    const reason = error instanceof Error ? error.name : "unknown";
    const stack = error instanceof Error ? error.stack : undefined;
    const at = stack?.match(/rename\.mts:\d+/)?.[0] ?? null;
    const last = requests.at(-1);
    const source = last?.server === server ? (running?.logs() ?? "") : logs;
    const log = stripVTControlCharacters(source)
      .split("\n")
      .filter((line) => last?.request_id && line.includes(`request{id=${last.request_id} `));
    return {
      check: "rename",
      outcome: "failed",
      build: build(),
      failed: { step, reason, at, log },
      requests,
    };
  } finally {
    await page?.context().close();
    await running?.stop();
    await stopPreviews();
  }
}

/** Print the report where a script can read it, and fail without quoting private values. */
export function settle(report: Report) {
  console.log(JSON.stringify(report));
  assert.equal(report.outcome, "passed", `The rename journey failed at ${report.failed?.step}`);
}

/**
 * The journey passes, and notices when the block leads elsewhere or when the
 * workspace is open to someone it should not be.
 */
export async function checkRename(database: Postgres, browser: Browser) {
  settle(await rename(database, browser));
  const admit = (db: Postgres) =>
    db.sql(`INSERT INTO memberships (workspace_id, account_id, role)
      SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
      WHERE w.name='North' AND a.username='bea'`);
  for (const [step, status, altered] of [
    ["reload", 200, { destination: "https://elsewhere.example/" }],
    ["deny", 200, { workspace: "South" }],
    ["deny", 200, { prepare: admit }],
  ] as const) {
    database.reset();
    const report = await rename(database, browser, altered);
    const text = JSON.stringify(report);
    assert.equal(report.outcome, "failed", "The journey missed a change");
    assert.equal(report.failed?.step, step, text);
    const request = report.requests.findLast((r) => r.step === step && r.status === status);
    assert(request?.request_id, "The failure cannot be found in the server's log");
    assert.match(request.operation, /^POST \/api\/workspaces\/\{id\}\/blocks$/);
    assert.match(String(report.failed.at), /^rename\.mts:\d+$/);
    assert(report.failed.log.some((line) => line.includes("/blocks")));
    for (const secret of [
      ...["North", "South", "CRM", "Taken", "alex", "bea", "cam", "example", "127.0.0.1"],
      ...["__Host-", "Bearer", workspacePassword],
    ])
      assert(!text.includes(secret), "The report repeats private details");
    assert.doesNotMatch(text, new RegExp(uuids.source));
  }
}
