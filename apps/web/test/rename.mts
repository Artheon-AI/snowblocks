import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

import { createClientWith, LEVEL, type SnowblocksApiClient } from "@snowblocks/api-client";
import type { Browser } from "playwright";

import { sales, visit } from "./blocks.mts";
import { build, launch, stopPreviews, webOrigin } from "./support.mts";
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
/** How a client reaches the instance. */
type Kind = "browser" | "desktop" | "script";
/** Printed as one line of JSON. Holds no names, addresses, IDs of records, tokens or cookies. */
export type Report = {
  check: "rename";
  outcome: "passed" | "failed";
  build: ReturnType<typeof build>;
  clients: Record<Client, Kind>;
  /** Where it failed, how, at which request and what the server logged about that one. */
  failed?: {
    step: Step;
    reason: string;
    at: string | null;
    request: Request | null;
    log: string[];
  };
  requests: Request[];
};
type Send = (request: globalThis.Request) => Promise<Response>;
/** Alex on the desktop: signed in, with the app's own interface to rename a block. */
type Desktop = {
  /** Requests of the native host, for what the journey only reads. */
  send: Send;
  /** Rename the block at `link` in the app, as a person would. */
  rename: (link: string, from: string, to: string) => Promise<void>;
};
type Setup = {
  url: string;
  origin: string;
  instance_id: string;
  /** Report a request that the app's interface made. */
  record: (method: string, url: string, response: Response) => void;
};

const uuids = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const renamed = "Sales team";

/**
 * Alex renames a block. Cam sees it in a browser after a reload and again after
 * the server restarts. Bea, who works elsewhere, is refused with the exact IDs,
 * and the other workspace stays as it was. Starts on an empty database.
 */
export async function rename(
  database: Postgres,
  browser: Browser,
  {
    connect,
    programs,
    webPort,
  }: {
    /** Sign Alex in on the desktop. Without it a script stands in for Alex's client. */
    connect?: (setup: Setup) => Promise<Desktop>;
    /** Other programs under test, to name in the report. */
    programs?: Record<string, string>;
    webPort?: number;
  } = {},
): Promise<Report> {
  const requests: Request[] = [];
  const reading: Promise<void>[] = [];
  let step: Step = "set-up";
  /** Whose request the journey is looking at. */
  let acting: Client = "owner";
  let server = 1;
  let running: Awaited<ReturnType<typeof launch>> | undefined;
  let page: Awaited<ReturnType<typeof visit>>["page"] | undefined;
  let logs = "";

  function record(client: Client, method: string, url: string, response: Response) {
    const request: Request = {
      step,
      client,
      server,
      request_id: response.headers.get("x-request-id"),
      operation: `${method} ${new URL(url).pathname.replaceAll(uuids, "{id}")}`,
      status: response.status,
    };
    requests.push(request);
    if (response.ok) return;
    const read = async () => {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (body?.error) request.error = body.error;
    };
    reading.push(read());
  }
  const report = () => ({
    check: "rename" as const,
    build: build(programs),
    clients: {
      owner: connect ? ("desktop" as const) : ("script" as const),
      member: "browser" as const,
      outsider: "script" as const,
    },
  });
  const client = (name: Client, url: string, send: Send): SnowblocksApiClient =>
    createClientWith(url, async (request) => {
      acting = name;
      const response = await send(request);
      record(name, request.method, request.url, response.clone());
      return response;
    });
  const session =
    (url: string, cookie: string): Send =>
    (request) => {
      const headers = new Headers({ ...Object.fromEntries(request.headers), ...LEVEL });
      headers.set("cookie", cookie);
      headers.set("origin", url);
      return fetch(new Request(request, { headers }));
    };

  try {
    const seeded = await seedTeam(database, "rename-" + crypto.randomUUID(), webPort);
    running = seeded.running;
    const { url, port } = running;
    const { instance_id } = seeded;
    const origin = await webOrigin("127.0.0.1", url, webPort);
    const alex = await signIn(url, instance_id, "alex");
    const bea = await signIn(url, instance_id, "bea");
    const place = await alex.enter("North");
    const elsewhere = await alex.enter("South");
    const { workspace_id } = place.context;
    const desktop = await connect?.({
      ...{ url, origin, instance_id },
      record: (method, path, response) => record("owner", method, path, response),
    });
    const owner = client("owner", url, desktop?.send ?? session(url, alex.cookie));
    const outsider = client("outsider", url, session(url, bea.cookie));

    const list = async ({ context }: typeof place) => {
      const path = { workspace_id: context.workspace_id };
      const { data } = await owner.POST("/api/workspaces/{workspace_id}/blocks", {
        params: { path },
        body: { workspace: context, seen: [] },
      });
      assert(data);
      return data;
    };
    const save = async ({ context }: typeof place) => {
      const path = { workspace_id: context.workspace_id };
      const { data } = await owner.POST("/api/workspaces/{workspace_id}/blocks/add", {
        params: { path },
        body: {
          ...{ workspace: context, operation_id: crypto.randomUUID(), seen: [] },
          ...{ ...sales, paint: "blue" },
        },
      });
      assert(data && "block" in data);
      const { position, mark } = data;
      return { ...data.block, seen: [{ position, mark }] };
    };

    step = "add";
    const block = await save(place);
    await save(elsewhere);
    const untouched = await list(elsewhere);
    const link = `${origin}/instances/${instance_id}/workspaces/${workspace_id}?page=block-${block.block_id}`;
    const member = await visit(browser, link, "North", "cam", { width: 1200, height: 768 });
    page = member.page;
    page.on("response", (response) => {
      if (!response.url().endsWith("/blocks")) return;
      const [status, headers] = [response.status(), response.headers()];
      // Its error is read later, but the request takes its place in the report now.
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(await response.body().catch(() => new Uint8Array()));
          controller.close();
        },
      });
      record(
        "member",
        response.request().method(),
        response.url(),
        new Response(body, { status, headers }),
      );
    });
    await member.heading(sales.name);

    step = "rename";
    const params = { path: { workspace_id } };
    const change = {
      block_id: block.block_id,
      version: block.version,
      seen: block.seen,
      set: { name: renamed },
    };
    const editing = "POST /api/workspaces/{id}/blocks/edit";
    if (desktop) await desktop.rename(link, sales.name, renamed);
    else
      await owner.POST("/api/workspaces/{workspace_id}/blocks/edit", {
        params,
        body: { workspace: place.context, operation_id: crypto.randomUUID(), ...change },
      });
    const edits = requests.filter((r) => r.client === "owner" && r.operation === editing);
    assert.deepEqual(
      edits.map(({ status }) => status),
      [200],
    );
    const after = await list(place);
    assert.equal(after.blocks.find((b) => b.block_id === block.block_id)?.name, renamed);

    const reload = async () => {
      acting = "member";
      await member.page.reload();
      await member.heading(renamed);
      await member.tile(renamed).waitFor();
      assert.equal(await member.tile(sales.name).count(), 0);
      const link = member.page.getByRole("link", { name: "Open " + renamed });
      assert.equal(await link.getAttribute("href"), sales.destination);
      await member.page.getByText(sales.destination, { exact: true }).waitFor({ timeout: 2000 });
    };
    const deny = async () => {
      const directory = await outsider.POST("/api/workspaces", { body: bea.actor });
      assert(directory.data);
      // Alex's own membership, and every one that Bea has.
      const memberships = [place.workspace, ...directory.data.workspaces];
      for (const { membership_id } of memberships) {
        const context = { actor: bea.actor, workspace_id, membership_id };
        const refused = ({ response, error }: { response: Response; error?: unknown }) => {
          assert.equal(response.status, 403);
          assert.deepEqual(error, { error: "forbidden" });
        };
        const read = await outsider.POST("/api/workspaces/{workspace_id}/blocks", {
          params,
          body: { workspace: context, seen: [] },
        });
        refused(read);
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
        refused(write);
      }
      const { data: listed } = await outsider.POST("/api/workspaces", { body: bea.actor });
      assert(listed && !listed.workspaces.some((w) => w.workspace_id === workspace_id));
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
    await Promise.all(reading);
    return { ...report(), outcome: "passed", requests };
  } catch (error) {
    // The client in question may have asked for more since, and others too.
    const asked = requests.filter((r) => r.step === step && r.client === acting);
    const request =
      asked.findLast((r) => acting !== "outsider" && r.status >= 400) ?? asked.at(-1) ?? null;
    await Promise.all(reading);
    // The message may quote names and addresses, so only its kind is kept.
    const reason = error instanceof Error ? error.name : "unknown";
    const stack = error instanceof Error ? error.stack : undefined;
    const at = stack?.match(/rename\.mts:\d+/)?.[0] ?? null;
    const source = request?.server === server ? (running?.logs() ?? "") : logs;
    const log = stripVTControlCharacters(source)
      .split("\n")
      .filter((line) => request?.request_id && line.includes(`request{id=${request.request_id} `));
    return {
      ...report(),
      outcome: "failed",
      failed: { step, reason, at, request, log },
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

export async function checkRename(database: Postgres, browser: Browser) {
  settle(await rename(database, browser));
}
