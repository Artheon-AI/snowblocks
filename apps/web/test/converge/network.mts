import { setTimeout as delay } from "node:timers/promises";

import type { APIResponse, Page, Request, Route } from "playwright";

import type { Place } from "../blocks.mts";
import type { Random } from "./random.mts";

/** Counted, to know that a run did what it says. */
export type Tally = Record<string, number>;
export const count = (tally: Tally, what: string) => void (tally[what] = (tally[what] ?? 0) + 1);

type Answer = { reply: APIResponse; text: string };
export type Send = (body: string) => Promise<Answer>;
/** Rewrites what a page sends, or what it is answered. */
export type Rewriting = {
  /** Sends something else in its place, and has the answer. */
  request?: (operation: string, body: string, send: Send) => Promise<Answer>;
  reply?: (operation: string, body: string) => string;
};

/** The network between one page and the instance, with a fate for each request. */
export async function network(
  page: Page,
  chance: Random,
  tally: Tally,
  { request: rewritten, reply: answered }: Rewriting,
) {
  let calm = false;
  let isCut = false;
  const cutting = new Set<() => Promise<void>>();
  /** Every change that this page heard was saved, with the mark of where. */
  const heard: { operation: string; mark: string }[] = [];
  /** The last answer for each membership. Nothing gives one of them what another was told. */
  let last: Record<string, string> = {};
  // Nor does anything give a page what the one before it was told. It may ask the same again, with
  // an older copy of its device, and could not tell.
  page.on("request", (request) => {
    if (request.isNavigationRequest()) last = {};
  });
  /** Nothing brings back what was said before the instance went back to a copy. */
  function forget(request: Request, text: string) {
    if (!(JSON.parse(text) as { restored: boolean }).restored) return;
    const { workspace } = request.postDataJSON() as { workspace: Place["context"] };
    delete last[workspace.membership_id];
  }
  const waiting = new Set<() => void>();
  /** Not while everything is to calm down. */
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      if (calm) return resolve();
      const done = () => (clearTimeout(timer), waiting.delete(done), resolve());
      const timer = setTimeout(done, ms);
      waiting.add(done);
    });
  async function pass(route: Route, kind: string) {
    const operation = operationOf(route.request().url());
    const answers = last;
    const send = async (postData?: string) => {
      const reply = await route.fetch(postData === undefined ? {} : { postData });
      return { reply, text: await reply.text() };
    };
    const fetched = async () => {
      const { reply, text } = await (rewritten
        ? rewritten(operation, route.request().postData()!, send)
        : send());
      return { reply, text: reply.ok() && answered ? answered(operation, text) : text };
    };
    if (calm && !answered && !rewritten) return route.continue();
    if (calm) {
      const { reply, text } = await fetched();
      return route.fulfill({ response: reply, body: text });
    }
    const fate = chance.next();
    const ms = chance.upTo(kind === "feed" ? 150 : 400);
    if (kind === "feed") {
      if (fate < 0.1) {
        count(tally, "changes lost");
        return route.abort();
      }
      const { reply, text } = await fetched();
      const { workspace } = route.request().postDataJSON() as { workspace: Place["context"] };
      const older = answers[workspace.membership_id];
      if (reply.ok() && fate < 0.2 && older) {
        // Something in between repeats an older answer.
        count(tally, "changes repeated");
        return route.fulfill({ response: reply, body: older });
      }
      const told = reply.ok()
        ? (JSON.parse(text) as { after: number; changes: { position: number }[] })
        : undefined;
      if (told && fate < 0.35 && told.changes.length) {
        // What it says is right as far as it goes, but its beginning is missing.
        count(tally, "a gap in the changes");
        const [missing, ...changes] = told.changes;
        return route.fulfill({
          response: reply,
          body: JSON.stringify({ ...told, after: missing!.position, changes }),
        });
      }
      if (reply.ok()) answers[workspace.membership_id] = text;
      await wait(ms);
      return route.fulfill({ response: reply, body: text });
    }
    if (kind === "list") {
      if (fate < 0.15) {
        count(tally, "a list lost");
        return route.abort();
      }
      const { reply, text } = await fetched();
      if (operation === "blocks" && reply.ok()) forget(route.request(), text);
      if (fate < 0.7) {
        count(tally, "a late list");
        await wait(ms * 2);
      }
      return route.fulfill({ response: reply, body: text });
    }
    // Something the person changed.
    if (fate < 0.12) {
      count(tally, "a request lost");
      await delay(250);
      return route.abort();
    }
    if (fate < 0.24) {
      await fetched();
      count(tally, "a reply lost");
      return route.abort();
    }
    if (fate < 0.34) {
      await fetched();
      count(tally, "saved, but answered with an error");
      return route.fulfill({ status: 503, json: { error: "unavailable" } });
    }
    if (fate < 0.46) {
      await fetched();
      count(tally, "a request repeated");
    } else await wait(ms);
    const { reply, text } = await fetched();
    await wait(ms);
    await route.fulfill({ response: reply, body: text });
    if (!reply.ok()) return;
    const { operation_id } = route.request().postDataJSON() as { operation_id: string };
    heard.push({ operation: operation_id, mark: (JSON.parse(text) as { mark: string }).mark });
  }
  await page.route(
    /\/blocks(\/changes|\/add|\/edit|\/share|\/remove)?$|\/(layout|rename)$|\/records\/\w+$|\/crm\/pipeline/,
    async (route) => {
      const operation = operationOf(route.request().url());
      const kind =
        operation === "blocks/changes"
          ? "feed"
          : /^(blocks|records\/(list|ids|read|history)|crm\/pipeline.*)$/.test(operation)
            ? "list"
            : "change";
      const lost = () => route.abort().catch(() => {});
      if (isCut) return lost();
      // Whatever is under way has no answer either, even if the instance has done it.
      cutting.add(lost);
      // The page gave the request up meanwhile, or the instance is away.
      await pass(route, kind).catch(lost);
      cutting.delete(lost);
    },
  );
  /** What this page asked for and has no answer to. The feed is always one of them. */
  const open = new Set<Request>();
  page.on("request", (request) => {
    if (
      /^(blocks(\/add|\/edit|\/share|\/remove)?|layout|rename|records\/\w+)$/.test(
        operationOf(request.url()),
      )
    )
      open.add(request);
  });
  const over = (request: Request) => void open.delete(request);
  page.on("requestfinished", over).on("requestfailed", over);
  return {
    heard,
    isWaiting: () => open.size > 0,
    /** This page has no connection, or has one again. The browser says so too. */
    async cut(is: boolean) {
      isCut = is;
      await page.context().setOffline(is);
      if (is) await Promise.all([...cutting].map((lose) => lose()));
    },
    calm() {
      calm = true;
      for (const done of waiting) done();
    },
  };
}

/** What a request is for, such as `blocks/edit`. */
const operationOf = (url: string) =>
  /^\/api\/workspaces\/[^/]+\/(.*)$/.exec(new URL(url).pathname)?.[1] ?? "";

export const faults = [
  ...["changes lost", "changes repeated", "a gap in the changes", "a list lost", "a late list"],
  ...["a request lost", "a request repeated", "a reply lost", "saved, but answered with an error"],
];
