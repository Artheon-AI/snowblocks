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

/** Somebody is erased while the first save of a note that names them is on its way for a while. */
async function waiting() {
  const server = writers(null);
  const nora = server.page();
  nora.store.show(() => about);
  nora.store.load();
  await nora.start("contact-1");
  nora.line("loses the request");
  nora.type(() => "Met contact-2, that is Bea");
  await wait(100);
  expect(nora.asked).toHaveLength(1);
  server.eraseOther("contact-2");
  return { server, nora };
}
type Waiting = Awaited<ReturnType<typeof waiting>>;
test.each<[string, (now: Waiting) => unknown]>([
  ["the editor closes", ({ nora }) => nora.leave()],
  ["they leave the field", ({ nora }) => nora.writing.leave(nora.id())],
  ["a window asks whether it is saved", ({ nora }) => void nora.writing.settled(nora.id())],
  ["they type on", ({ nora }) => nora.type((text) => text + " again")],
  ["the page goes out of sight", ({ nora }) => nora.writing.flush()],
  ["the server answers again", ({ nora }) => nora.writing.askAgain()],
  ["it is time for another attempt", () => {}],
])("a new note that waited names nobody who was erased since, when %s", async (_, act) => {
  const { server, nora } = await waiting();
  nora.line("fine");
  await act({ server, nora });
  await wait(30_000);
  expect(server.added()).toBe(0);
  expect(nora.asked).toHaveLength(1);
  expect(nora.state().isLook).toBe(true);
  nora.writing.looked(nora.id());
  await wait(100);
  expect(server.added()).toBe(1);
});

test("a page that closes before it knows who is there keeps the note for the next start", async () => {
  const { server, nora } = await waiting();
  await nora.leave();
  const next = nora.reload();
  await wait(30_000);
  expect([server.added(), next.asked]).toEqual([0, []]);
  expect(next.writing.state(next.id()).isLook).toBe(true);
  expect(next.writing.text(next.id(), "text")).toBe("Met contact-2, that is Bea");
});

test("a note that waited goes once everybody in it is known to be there", async () => {
  const server = writers(null);
  const nora = server.page();
  await nora.start("contact-1");
  nora.line("loses the request");
  nora.type(() => "Met Ada");
  await wait(100);
  await nora.leave();
  nora.line("fine");
  await wait(30_000);
  expect([server.added(), server.note()!.text]).toEqual([1, "Met Ada"]);
  expect(nora.heard.unsaved).toBe(0);
});

test("a new note hears of a read that ended with something older than what is there", async () => {
  const { server, nora, add } = inWindow();
  await wait(100);
  nora.reads("wait");
  const answer = add("Met Ada");
  await wait(100);
  // A list says something newer of both in between.
  nora.store.take({
    ...{ revision: 9, mark: "first 9", linked: [], people: [] },
    records: about.map((id) => ({ kind: "contact", id, version: 9 })) as never,
  });
  nora.reads("come");
  await wait(100);
  expect(server.added()).toBe(1);
  expect(await answer).toBe("added");
});
