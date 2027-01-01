// Naming somebody with "@", a press on a mention and the form for a link, for test/notes.mts.
import assert from "node:assert/strict";

import type { Note } from "./on.mts";

const uuid = (at: number) => `019b7000-1111-7222-8333-${String(at).padStart(12, "0")}`;
const contact = (id: string) => `@[contact:${id}]`;
const ines = "019b7000-1111-7222-8333-444455556666";
const mara = `@[member:${uuid(1)}]`;

const listOf = ({ page }: Note) => page.getByRole("listbox", { name: "Whom to mention" });
/** The rows as somebody reads them, once they say this. */
async function rowsAre(note: Note, wanted: string[], about: string) {
  const rows = listOf(note).getByRole("option");
  const read = () =>
    rows.evaluateAll((all) =>
      all.map((row) =>
        [...row.children]
          .slice(1)
          .map((one) => one.textContent)
          .join(" · "),
      ),
    );
  for (let left = 60; left && JSON.stringify(await read()) !== JSON.stringify(wanted); left--)
    await note.page.waitForTimeout(25);
  assert.deepEqual(await read(), wanted, about);
}
const isGone = (note: Note) => listOf(note).waitFor({ state: "detached", timeout: 3_000 });
const marked = (note: Note) => listOf(note).locator("[aria-selected=true]");

async function namesWithKeys(note: Note) {
  const { open, type, press, is, text, ask, page } = note;
  await open("");
  await type("write to a@berg.example");
  await page.waitForTimeout(150);
  assert.equal(await listOf(note).count(), 0, "an @ inside of a word is a letter");
  await ask.searched();
  await open("");
  await type("Ask @");
  await rowsAre(
    note,
    [
      ...["Ines Novak · Your team", "Mara Voss · Your team"],
      ...["Sam Lind (sam) · Your team", "Sam Lind (sam2) · Your team"],
      ...["Ines Castell · Berg Interiors", "Ines Castell · Halden Robotics", "Mara Ines Holm · "],
    ],
    "the team first, then contacts, and seven of them",
  );
  await type("ines");
  await rowsAre(
    note,
    [
      ...["Ines Novak · Your team", "Ines Castell · Berg Interiors"],
      ...["Ines Castell · Halden Robotics", "Inestor · ", "Mara Ines Holm · "],
    ],
    "names that begin so stand first",
  );
  assert.deepEqual(
    (await ask.searched()).toSorted(),
    ["company", "contact", "deal"],
    "all were known, so nobody asked again",
  );
  assert(await text.evaluate((one) => one === document.activeElement), "the text has the keyboard");
  const active = await text.getAttribute("aria-activedescendant");
  assert.equal(await marked(note).getAttribute("id"), active, "the marked row is told");
  await press("ArrowUp");
  assert.match((await marked(note).textContent()) ?? "", /Mara Ines Holm/);
  await press("ArrowDown", "ArrowDown", "ArrowDown", "Enter");
  await isGone(note);
  assert.equal(await text.getAttribute("aria-activedescendant"), null);
  await type("and @mar");
  await rowsAre(note, ["Mara Voss · Your team", "Mara Ines Holm · "], "by the first word");
  await press("Tab");
  // Whoever types the space too has only the one that is there.
  await type(" agree.");
  const all = `Ask ${contact(uuid(11))} and ${mara} agree.`;
  await is(all, "with keys alone, the one of two with the same name");
  await press("Mod+z");
  await is(all.replace(" agree.", ""), "what came after it is taken back by itself");
  await press("Mod+z");
  await is(`Ask ${contact(uuid(11))} and @mar`, "one step brings the letters back");
  await page.waitForTimeout(100);
  assert.equal(await listOf(note).count(), 0, "and no list");
}

/** Only the first space that is typed directly behind a name goes into the one that is there. */
async function spareSpace(note: Note) {
  const { open, type, press, is, take } = note;
  const named = async (before = "") => {
    await open(before);
    await type(before ? " @mar" : "@mar");
    await listOf(note).waitFor();
    await press("Enter");
    await isGone(note);
  };
  await named();
  await type("  and");
  await is(`${mara}  and`, "a second one is theirs");
  await named();
  await type("a");
  await press("Backspace");
  await type(" b");
  await is(`${mara}  b`, "not after something else was typed");
  await named();
  await press("ArrowLeft", "ArrowRight");
  await type(" b");
  await is(`${mara}  b`, "nor after the cursor went elsewhere");
  await named("one");
  await take(`zero\n\none ${mara}`);
  await type(" b");
  await is(`zero\n\none ${mara} b`, "also when somebody else wrote meanwhile");
}

async function leavesTheList(note: Note) {
  const { open, type, press, is, text, tool, page, ask } = note;
  await open("- [ ] ");
  await type("@ines c");
  await rowsAre(
    note,
    ["Ines Castell · Berg Interiors", "Ines Castell · Halden Robotics"],
    "two words",
  );
  await press("Mod+Enter");
  await is("- [x] @ines c", "the box is ticked, and the list stays");
  await press("Escape");
  await isGone(note);
  assert(await text.evaluate((one) => one === document.activeElement), "Esc closes only the list");
  await type("a");
  await listOf(note).waitFor();
  await type("x");
  await isGone(note);
  await press("Enter");
  await type("on");
  await is("- [x] @ines cax\n- [ ] on", "without a match the letters stay, and Enter is a line");
  await open("Berg");
  await tool(/^Mention/).click();
  await type("berg");
  await rowsAre(
    note,
    ["Berg Interiors · Company", "Berg Interiors · Deal"],
    "a company and a deal with one name",
  );
  await listOf(note).getByRole("option").last().click();
  await is(`Berg @[deal:${uuid(30)}]`, "with the pointer");
  assert(await text.evaluate((one) => one === document.activeElement));
  await open("");
  await type("(");
  await tool(/^Mention/).click();
  await listOf(note).waitFor();
  await is("(@", "no space after a bracket");
  await page.getByRole("button", { name: "After it" }).focus();
  await isGone(note);
  // So many letters can follow it, and no more.
  await open("");
  await type(`@ines ${"c".repeat(40)}`);
  assert.equal(await listOf(note).count(), 0);
  await ask.searched();
  await open(`${contact(ines)} one`);
  await type(" two");
  await page.waitForTimeout(200);
  assert.deepEqual(await ask.searched(), [], "nobody is asked while no list is open");
}

async function waitsForAnswers(note: Note) {
  const { open, type, press, ask, is, page } = note;
  await ask.server({ holds: true });
  await open("");
  await type("@ines");
  await rowsAre(note, ["Ines Novak · Your team"], "the team is there at once");
  await ask.server({ holds: false });
  await rowsAre(
    note,
    [
      ...["Ines Novak · Your team", "Ines Castell · Berg Interiors"],
      ...["Ines Castell · Halden Robotics", "Inestor · ", "Mara Ines Holm · "],
    ],
    "the others stand below it",
  );
  await ask.server({ holds: true });
  await open("");
  await type("@voss");
  await rowsAre(note, ["Mara Voss · Your team"], "a member by the second word");
  await page.waitForTimeout(150);
  await ask.server({ holds: false });
  await page.waitForTimeout(50);
  await rowsAre(note, ["Mara Voss · Your team"], "who keeps their place");
  await press("Enter");
  await is(mara, "chosen");
  await ask.server({ fails: true });
  await type("@ines");
  await rowsAre(note, ["Ines Novak · Your team"], "only the team");
  await page.getByText("Could not search. Check your connection.").waitFor();
  await ask.server({ fails: false });
  await press("Escape");
}

/** Somebody else changes the note while the list is open. */
async function staysAtItsPlace(note: Note) {
  const { open, type, take, press, is, text } = note;
  await open("one\n\ntwo");
  await type(" @mar");
  await listOf(note).waitFor();
  const gap = async () => {
    await note.page.waitForTimeout(80);
    const [list, line] = [
      await listOf(note).boundingBox(),
      await text.locator("p").last().boundingBox(),
    ];
    return Math.round(list!.y - line!.y);
  };
  const before = await gap();
  await take("zero\n\none @mar\n\ntwo changed @mar");
  await listOf(note).waitFor();
  assert(Math.abs((await gap()) - before) <= 1, "the list goes with its line");
  await press("Enter");
  await type("x");
  await is(`zero\n\none @mar\n\ntwo changed ${mara} x`, "exactly what was typed is replaced");
  await open("one\n\ntwo");
  await type(" @mar");
  await listOf(note).waitFor();
  await take("one");
  await isGone(note);
  await is("one", "the line is gone, and the list with it");
}

async function opensMentions(note: Note) {
  const { open, ask, page, text, press, is, type } = note;
  const all = `${contact(ines)} ${mara} [site](https://a.example/x)`;
  await ask.rename("Ines Castell");
  await open(all);
  await ask.opened();
  const chip = (name: string) => text.locator("[data-mention]").filter({ hasText: name });
  const left = await ask.left();
  await chip("Ines Castell").click();
  assert.deepEqual(await ask.opened(), [{ place: `record-contact-${ines}` }]);
  assert((await ask.left()) > left, "saved before it opens");
  await press("Escape");
  await chip("Ines Castell").click({ modifiers: ["ControlOrMeta"] });
  await chip("Ines Castell").click({ button: "middle" });
  const apart = { place: `record-contact-${ines}`, separate: true };
  assert.deepEqual(await ask.opened(), [apart, apart], "in a tab of its own");
  await chip("Mara Voss").click();
  assert.deepEqual(await ask.opened(), [], "a colleague opens nothing");
  await ask.trash(ines);
  await text.getByTitle("In the trash").waitFor();
  await ask.read();
  const read = page.getByRole("region", { name: "To read" });
  await read.getByTitle("In the trash").click();
  assert.equal((await ask.opened()).length, 1, "one in the trash has its page");
  await ask.erase(ines);
  await chip("Removed contact").click();
  await read.getByText("Removed contact").click();
  assert.deepEqual(await ask.opened(), [], "nobody is there any more");
  await ask.erase("");

  // A link opens with a key, in a tab of its own.
  await page.context().route("https://a.example/**", (route) => route.fulfill({ body: "there" }));
  const [other] = await Promise.all([
    page.context().waitForEvent("page"),
    text.getByRole("link", { name: "site" }).click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await other.waitForURL("https://a.example/x");
  await other.close();
  const pages = page.context().pages().length;
  await text.getByRole("link", { name: "site" }).click();
  await page.waitForTimeout(100);
  assert.equal(page.context().pages().length, pages, "a press only puts the cursor there");

  // Cut and pasted two lines below it stays one piece with its name.
  await open(`${contact(ines)}\n\ntwo\n\nthree`);
  await page.waitForTimeout(250);
  await press("Mod+Home", "Shift+ArrowRight", "Mod+x");
  await press("ArrowDown", "ArrowDown", "End", "Mod+v");
  await type("!");
  await is(`two\n\nthree${contact(ines)}!`, "moved with the keys");
  assert.equal(await chip("Ines Castell").count(), 1);
}

async function links(note: Note) {
  const { open, type, press, is, page, text, take, tool } = note;
  const field = page.getByRole("textbox", { name: "Address" });
  const back = () => text.evaluate((one) => one === document.activeElement);
  const choose = async (address: string) => {
    await tool("Link").click();
    await field.fill(address);
    await press("Enter");
  };
  await open("See");
  await type(" ");
  await choose("halden-robotics.example");
  await field.waitFor({ state: "detached" });
  await type(" now");
  const here = "[halden-robotics.example](https://halden-robotics.example)";
  await is(`See ${here} now`, "the address itself, with a space after it");
  await open(`one **two** ${contact(ines)} three\n\nfour`);
  await press("Mod+a");
  await choose("https://a.example/x_(y)*z");
  await field.waitFor({ state: "detached" });
  assert(await back(), "the keyboard is back in the text");
  const saved = await note.ask.text();
  assert.equal(
    await text
      .locator("a")
      .evaluateAll((all) =>
        all.every((one) => one.getAttribute("href") === "https://a.example/x_(y)*z"),
      ),
    true,
  );
  assert.match(saved, /@\[contact:/, "whoever is mentioned stays");
  await open(saved);
  await is(saved, "the same link when it is read again");
  await press("Mod+a");
  await choose("b.example");
  await field.waitFor({ state: "detached" });
  assert(!(await note.ask.text()).includes("a.example"), "another address takes the place of it");

  for (const no of [
    "javascript:alert(1)",
    "data:text/html,x",
    "//host/x",
    "java\tscript:x",
    "two words",
    "word",
  ]) {
    await open("word");
    await press("Mod+a");
    await choose(no);
    await page.getByText("This is not an address.").waitFor();
    await press("Escape");
    await field.waitFor({ state: "detached" });
    await is("word", no);
    assert(await back(), "Esc closes only the form");
  }
  await open("word");
  await press("Mod+a");
  await choose("ada@berg.example");
  // The keyboard is back in the text only when the form is gone.
  await field.waitFor({ state: "detached" });
  await is("[word](mailto:ada@berg.example)", "the address of a person");
  await text.and(page.locator(":focus")).waitFor();
  await type("!");
  await is("[word](mailto:ada@berg.example)!", "what comes next takes the place of no word");
  await open("word");
  await choose("");
  await field.waitFor({ state: "detached" });
  await is("word", "nothing typed, nothing done");
  // The browser writes into the text itself, as it does for a drop or a tool of its own.
  for (const [address, becomes] of [
    ["javascript:alert(1)", "word\n\nhere"],
    ["https://a.example/", "word\n\n[here](https://a.example/)"],
  ] as const) {
    await open("word");
    await text.locator("p").evaluate((line, address) => {
      line.insertAdjacentHTML("afterend", `<p><a href="${address}">here</a></p>`);
    }, address);
    await is(becomes, address);
    assert.equal(
      await text.locator('a:not([href^="https:"])').count(),
      0,
      "no other can be pressed",
    );
  }

  // Somebody else changes the note while the form is open.
  await open("one two");
  await press("Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft");
  await tool("Link").click();
  await field.fill("a.example");
  await take("zero\n\none more two");
  await press("Enter");
  await is("zero\n\none more [two](https://a.example)", "on the words that were chosen");
  await open("one two");
  await press("Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft");
  await tool("Link").click();
  await field.fill("a.example");
  await take("one 2");
  await press("Enter");
  await page.getByText("These words have changed.").waitFor();
  await press("Escape");
  await is("one 2", "or nowhere");
}

/** A keyboard on the screen asks the page for Enter, and does it itself unless the page did. */
async function takesWithoutKeys(note: Note) {
  const { open, page, is, type } = note;
  await open("");
  await type("@mar");
  await listOf(note).waitFor();
  await page.evaluate(() => {
    const given = { inputType: "insertParagraph", bubbles: true, cancelable: true };
    if (document.activeElement!.dispatchEvent(new InputEvent("beforeinput", given)))
      document.execCommand("insertParagraph");
  });
  await is(mara, "chosen, and no new line");
}

export const namingChecks = [
  ...[namesWithKeys, spareSpace, leavesTheList, waitsForAnswers, staysAtItsPlace],
  ...[opensMentions, links, takesWithoutKeys],
];
