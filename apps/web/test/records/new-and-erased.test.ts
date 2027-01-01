import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { wait } from "./page";
import { writers } from "./writers";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

const about = ["contact-1", "contact-2"];
/** Somebody writes a note in the window for it, about two people whom the page has read. */
function inWindow() {
  const server = writers(null);
  const nora = server.page();
  nora.store.show(() => about);
  nora.store.load();
  const add = (text: string, whom = about) =>
    nora.writing.add(
      {
        ...{ kind: "note", id: "note-9", adds: { about: whom } },
        own: { text: { base: "", saved: "", mine: text } },
      },
      () => {},
    );
  return { server, nora, add };
}

test("a new note about somebody who was erased since is looked through first, and keeps its other links", async () => {
  const { server, nora, add } = inWindow();
  await wait(100);
  expect(nora.store.get("contact-2")).toBeDefined();
  server.eraseOther("contact-2");
  const answer = add("Met Ada and Bea");
  await wait(100);
  expect(await answer).toMatchObject({
    ...{ refused: { isLook: true }, adds: { about: ["contact-1"] } },
  });
  expect(server.added()).toBe(0);
  const again = add("Met Ada", ["contact-1"]);
  await wait(100);
  expect(await again).toBe("added");
  expect(server.note()).toMatchObject({ text: "Met Ada", about: ["contact-1"] });
});

test("a new note is about nobody who went to the trash since, and says nothing of it", async () => {
  const { server, add } = inWindow();
  await wait(100);
  server.trashOther("contact-2");
  const answer = add("Met Ada");
  await wait(100);
  expect(await answer).toBe("added");
  expect(server.note()).toMatchObject({ about: ["contact-1"] });
});

test("a note begun on a page loses only the link to whoever was erased, and is looked through", async () => {
  const server = writers(null);
  const nora = server.page();
  nora.store.show(() => about);
  nora.store.load();
  await wait(100);
  server.eraseOther("contact-2");
  await nora.start(...about);
  nora.type(() => "Met Bea");
  await wait(100);
  expect(nora.state().isLook).toBe(true);
  expect(server.added()).toBe(0);
  nora.writing.looked(nora.id());
  await wait(100);
  expect(server.note()).toMatchObject({ text: "Met Bea", about: ["contact-1"] });
});
