import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { wait } from "./page";
import { writers } from "./writers";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

/** Felix changes a line that Nora changed, and never hears what became of it. Then somebody is erased. */
async function disputed(mine: (text: string) => string, isReloaded = false) {
  const server = writers();
  const [nora, second] = [server.page(), server.page()];
  let felix = second;
  await nora.open();
  await felix.open();
  felix.line("loses the answer");
  nora.type((text) => text.replace("two", "theirs"));
  await wait(2_000);
  felix.type(mine);
  await wait(2_000);
  expect(felix.asked).toHaveLength(1);
  server.forget();
  await server.eraseIn({}, false);
  if (isReloaded) {
    felix = felix.reload();
    await felix.open();
  } else felix.line("fine");
  await server.news();
  await wait(30_000);
  return { server, felix };
}

test.each([false, true])(
  "a line that was in dispute is still asked about after its answer was erased, reloaded %s",
  async (isReloaded) => {
    const { server, felix } = await disputed((text) => text.replace("two", "mine"), isReloaded);
    expect(server.note()!.text).toBe("one\n\ntheirs\n\nthree");
    expect(felix.sees()).toContain("mine");
    expect(felix.heard.unsaved).toBe(1);
    expect(felix.state().isLook).toBe(true);
    felix.writing.looked(felix.id());
    await wait(2_000);
    expect(felix.questions()).toMatchObject([{ saved: "theirs", mine: "mine" }]);
    felix.choose("both");
    await wait(2_000);
    expect(server.note()!.text).toBe("one\n\ntheirs\n\nmine\n\nthree");
    expect(felix.heard.unsaved).toBe(0);
  },
);

test("a line in dispute that says what another one says is still asked about", async () => {
  const { server, felix } = await disputed((text) => text.replace("two", "three"));
  expect(server.note()!.text).toBe("one\n\ntheirs\n\nthree");
  expect(felix.sees()).toBe("one\n\nthree\n\nthree");
  expect([felix.heard.unsaved, felix.state().isLook]).toEqual([1, true]);
  expect(felix.questions()).toMatchObject([{ line: 1, saved: "theirs", mine: "three" }]);
  felix.writing.looked(felix.id());
  felix.choose("both");
  await wait(2_000);
  expect(server.note()!.text).toBe("one\n\ntheirs\n\nthree\n\nthree");
});

test("a line that was added above an edited one is not lost with the answer", async () => {
  const { server, felix } = await disputed((text) => text.replace("two", "new\n\ntwo edited"));
  expect(server.note()!.text).toBe("one\n\ntheirs\n\ntwo edited\n\nthree");
  expect(felix.sees()).toBe("one\n\ntheirs\n\nnew\n\ntwo edited\n\nthree");
  expect([felix.heard.unsaved, felix.state().isLook]).toEqual([1, true]);
  felix.writing.looked(felix.id());
  await wait(2_000);
  expect(server.note()!.text).toBe("one\n\ntheirs\n\nnew\n\ntwo edited\n\nthree");
  expect(felix.heard.unsaved).toBe(0);
});

test("what did arrive is there once, and nobody has to look through it", async () => {
  const { server, felix } = await disputed((text) => text + "\n\nfour");
  expect(server.note()!.text).toBe("one\n\ntheirs\n\nthree\n\nfour");
  expect(felix.sees()).toBe("one\n\ntheirs\n\nthree\n\nfour");
  expect(felix.state()).toMatchObject({ isLook: false, questions: {} });
  expect(felix.heard.unsaved).toBe(0);
});

test("a new note that arrived is not called erased when only its answer was", async () => {
  const server = writers(null);
  const nora = server.page();
  await nora.start("contact-1");
  nora.line("loses the answer");
  nora.type(() => "Met Ada");
  await wait(100);
  expect(server.added()).toBe(1);
  server.forget();
  await server.eraseIn({}, false);
  nora.type((text) => text + " and Bea");
  nora.line("fine");
  await wait(30_000);
  expect(nora.state().isGone).toBe(false);
  expect(nora.sees()).toBe("Met Ada and Bea");
  expect(nora.state()).toMatchObject({ isLook: true, isUnborn: false });
  nora.writing.looked(nora.id());
  await wait(2_000);
  expect([server.added(), server.note()!.text]).toEqual([1, "Met Ada and Bea"]);
});

test("a new note that was loaded again before its answer was read goes on with what they type", async () => {
  const server = writers(null);
  const first = server.page();
  first.reads(5_000);
  await first.start("contact-1");
  first.type(() => "One");
  // The server has it, and the page did not read it yet.
  await wait(100);
  expect([server.added(), first.heard.unsaved]).toEqual([1, 1]);
  // This one reads it before it hears that its own request arrived.
  const nora = first.reload(true, "waits");
  await nora.open();
  await wait(1_000);
  await nora.answers();
  nora.type((text) => text + " and more");
  await wait(5_000);
  expect([server.added(), server.note()!.text]).toEqual([1, "One and more"]);
  expect([nora.heard.unsaved, nora.heard.since]).toEqual([0, ""]);
});

test.each(["new", "known"])(
  "a %s note whose answer breaks the page says so and goes on",
  async (which) => {
    const broke = vi.fn();
    vi.stubGlobal("reportError", broke);
    const server = writers(which === "new" ? null : "Call", "One");
    const nora = server.page();
    await (which === "new" ? nora.start("contact-1") : nora.open());
    nora.trips(3);
    nora.type(() => "One");
    nora.type((text) => text + " more");
    await wait(2_100);
    expect(broke).toHaveBeenCalled();
    expect(nora.state().isUnsaved).toBe(true);
    nora.type((text) => text + " words");
    await wait(20_000);
    expect(server.note()!.text).toBe("One more words");
    expect([nora.heard.unsaved, nora.state().isUnsaved]).toEqual([0, false]);
    vi.unstubAllGlobals();
  },
);
