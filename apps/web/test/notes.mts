// The text of a note is written in Chromium and in WebKit, there also as on a phone. No screen shows
// it yet, so a page of the test does.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

import { devices, webkit, type Browser, type BrowserContextOptions, type Page } from "playwright";

import type { Asked } from "./notes/asked.ts";
import { namingChecks } from "./notes/naming.mts";
import { launch } from "./support.mts";
import { builtWith } from "./with-page.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const id = "019b7000-1111-7222-8333-444455556666";
const ines = `@[contact:${id}]`;

type Ask = {
  [Name in keyof Asked]: (...given: Parameters<Asked[Name]>) => Promise<ReturnType<Asked[Name]>>;
};
/** The note on this page, and what somebody does with it. */
async function noteOn(page: Page, isPhone: boolean) {
  const ask = new Proxy({} as Ask, {
    get:
      (_, name) =>
      (...given: unknown[]) =>
        page.evaluate(
          ([name, given]) =>
            (globalThis as unknown as { asked: Record<string, (...given: unknown[]) => unknown> })
              .asked[name]!(...given),
          [String(name), given] as const,
        ),
  });
  const text = page.getByRole("textbox", { name: "Text of the note" });
  // The editor loads after the page.
  await text.waitFor();
  const { keyboard } = page;
  const mod = await page.evaluate(() => (/Mac|iP/.test(navigator.platform) ? "Meta" : "Control"));
  return {
    ask,
    text,
    page,
    tool: (name: string | RegExp) =>
      page.getByRole("toolbar").getByRole("button", { name, exact: true }),
    /** Take in a text from outside. */
    take: async (theirs: string) => {
      assert(await ask.take(theirs));
      assert.equal(await ask.text(), theirs);
    },
    /** What a copy puts on the clipboard. */
    copied: () =>
      text.evaluate((element) => {
        const clipboardData = new DataTransfer();
        const given = { clipboardData, bubbles: true, cancelable: true };
        element.dispatchEvent(new ClipboardEvent("copy", given));
        const [plain, html] = ["text/plain", "text/html"].map((type) =>
          clipboardData.getData(type),
        );
        return { plain: plain!, html: html! };
      }),
    open: async (start: string) => {
      await ask.open(start);
      await ask.end();
    },
    is: async (wanted: string, about: string) => {
      await page
        .waitForFunction(
          (wanted) => (globalThis as unknown as { asked: Asked }).asked.text() === wanted,
          wanted,
          { timeout: 3_000 },
        )
        .catch(() => undefined);
      assert.equal(await ask.text(), wanted, about);
      // What stands on the page is what will be saved, and reads the same without the editor.
      const read = page.getByRole("region", { name: "To read" }).locator(".note-text");
      const words = (one: Element) =>
        [...one.querySelectorAll("p, h2, h3, li")]
          .map((line) => line.textContent?.trim())
          .filter(Boolean);
      await ask.read();
      assert.deepEqual(await text.evaluate(words), await read.evaluate(words), about);
    },
    /** Paste what a program put on the clipboard. */
    paste: (held: Record<string, string>) =>
      text.evaluate((element, held) => {
        const clipboardData = new DataTransfer();
        for (const [type, data] of Object.entries(held)) clipboardData.setData(type, data);
        const given = { clipboardData, bubbles: true, cancelable: true };
        element.dispatchEvent(new ClipboardEvent("paste", given));
      }, held),
    /** "Mod" is the key that commands have there. */
    press: async (...keys: string[]) => {
      for (const key of keys) await keyboard.press(key.replace("Mod", mod));
    },
    type: (words: string) => keyboard.type(words),
    tap: (...[place]: Parameters<typeof text.click>) =>
      isPhone ? text.tap(place) : text.click(place),
  };
}
export type Note = Awaited<ReturnType<typeof noteOn>>;

async function writes({ open, is, type, press, ask }: Note) {
  await open("");
  await type("Call with them");
  await is("Call with them", "words");
  await press("Enter");
  await type("## Next");
  await press("Enter");
  await type("They pay ");
  await press("Mod+b");
  await type("much");
  await press("Mod+b", "Shift+Enter");
  await type("and ");
  await press("Mod+i");
  await type("soon");
  await press("Mod+i", "Enter");
  await type("- one");
  await press("Enter");
  await type("two");
  await press("Shift+Enter");
  await type("more");
  await press("Enter", "Enter");
  await type("1. first");
  await press("Enter");
  await type("second");
  await press("Enter", "Enter");
  await type("[] ask");
  await press("Mod+Enter", "Enter");
  await type("send");
  await press("Enter", "Enter");
  await type("### Small");
  await press("Enter");
  await type("2 * 3 * 4, C:\\new and *this*");
  const whole =
    "Call with them\n\n## Next\n\nThey pay **much**\nand *soon*\n\n- one\n- two\n  more\n\n" +
    "1. first\n2. second\n\n- [x] ask\n- [ ] send\n\n### Small\n\n" +
    "2 * 3 * 4, C:\\new and \\*this\\*";
  await is(whole, "all formats");
  // Reads the same when it is opened again.
  await open(whole);
  await is(whole, "opened again");
  assert.deepEqual(await ask.saved(), [], "opening writes nothing");
}

async function typesStars({ open, is, type, press }: Note) {
  await open("");
  await type("We pay **much**");
  await is("We pay **much**", "bold when its last star is typed");
  await type(" and soon");
  await is("We pay **much** and soon", "and no more after it");
  await open("");
  await type("We pay **much**");
  await press("Mod+z");
  await is(String.raw`We pay \*\*much\*\*`, "one undo brings the letters back");
  await press("Shift+Mod+z");
  await is("We pay **much**", "and again");
  await press("Mod+z");
  await type(".");
  await is(String.raw`We pay \*\*much\*\*.`, "they stay letters");
  await open("");
  await type("* **All of it**: 2 * 3 * 4, 2**3 ** 4** and *this*");
  await press("Shift+Enter");
  await type("**a *b* c** ***both*** ****");
  await is(
    String.raw`- **All of it**: 2 * 3 * 4, 2\*\*3 \*\* 4\*\* and \*this\*` +
      "\n  " +
      String.raw`**a \*b\* c** \*\*\*both\*\*\* \*\*\*\*`,
    "in an item, and stars that are letters",
  );
  // Nothing goes over a break, in the editor as in the text.
  await open("");
  await type("**one");
  await press("Shift+Enter");
  await type("two**");
  await is(String.raw`\*\*one` + "\n" + String.raw`two\*\*`, "two lines");
}

async function changesLines({ open, is, type, press }: Note) {
  await open("## Title\n\n- one\n- two");
  await press("Home", "Backspace");
  await is("## Title\n\n- one\n\ntwo", "back to a paragraph");
  await press("Backspace");
  await is("## Title\n\n- onetwo", "joined with the line above");
  await press("Enter");
  await is("## Title\n\n- one\n- two", "split");
  await press("ArrowUp", "ArrowUp", "End", "Enter");
  await type("under");
  await is("## Title\n\nunder\n\n- one\n- two", "a paragraph after a heading");
  await press("Mod+a", "Delete");
  await type("x");
  await is("x", "everything replaced, and the first line kept its kind or not");
}

/** The browser says a moment later where the cursor went, and Enter can come before that. */
async function splitsAtTheCursor({ open, is, type, press, page }: Note) {
  await open("## Title");
  await press("ArrowLeft", "ArrowLeft");
  await page.evaluate(() => {
    const late = (event: Event) => event.isTrusted && event.stopImmediatePropagation();
    document.addEventListener("selectionchange", late, true);
    (globalThis as unknown as { inTime: () => void }).inTime = () =>
      document.removeEventListener("selectionchange", late, true);
  });
  await press("End", "Enter");
  await page.evaluate(() => (globalThis as unknown as { inTime: () => void }).inTime());
  await type("under");
  await is("## Title\n\nunder", "split where the cursor is");
}

async function ticksAndTurns({ open, is, press, ask, text, tap, tool, page }: Note) {
  await open("- [ ] one\n- [x] two");
  await page.getByRole("button", { name: "After it" }).focus();
  const left = await ask.left();
  await tap({ position: { x: 8, y: 10 } });
  await is("- [x] one\n- [x] two", "a press on the box");
  assert.equal(await text.evaluate((element) => element === document.activeElement), false);
  assert.equal(await ask.left(), left + 1, "a tick is saved at once");
  await tap({ position: { x: 60, y: 10 } });
  await is("- [x] one\n- [x] two", "a press on the words only puts the cursor there");
  await press("Mod+Enter");
  await is("- [ ] one\n- [x] two", "with the keyboard");

  await open("one\n\ntwo\n\n- three");
  await press("Mod+a");
  await tool("List").click();
  await is("- one\n- two\n- three", "all of them, because one was none");
  assert.equal(await tool("List").getAttribute("aria-pressed"), "true");
  await tool("Numbered list").click();
  await is("1. one\n2. two\n3. three", "numbers");
  await tool("Tick boxes").click();
  await is("- [ ] one\n- [ ] two\n- [ ] three", "boxes");
  await tool("Tick boxes").click();
  await is("one\n\ntwo\n\nthree", "back");
  await tool(/^Bold/).click();
  await tool(/^Italic/).click();
  await is("***one***\n\n***two***\n\n***three***", "bold and italic");
  await tool(/^Bold/).click();
  await tool("Heading").click();
  await is("## *one*\n\n## *two*\n\n## *three*", "headings");
  await press("Mod+z", "Mod+z");
  await is("***one***\n\n***two***\n\n***three***", "one step for each press");
  await press("Shift+Mod+z");
  await is("*one*\n\n*two*\n\n*three*", "and again");

  // Three lines with breaks between them are a heading and what stands below it.
  await open("one\ntwo\nthree");
  await tool("Heading").click();
  await is("## one\n\ntwo\nthree", "a heading has one line");
  await open("Ask");
  await tool(/^Mention/).click();
  await is("Ask @", "the sign for a mention, with a space before it");
}

async function leaves({ open, press, ask, text, page, type }: Note) {
  const hint = page.getByText("Write what was said. Type @ to mention somebody.");
  await open("");
  await hint.waitFor();
  await type("- ");
  await hint.waitFor({ state: "detached" });
  await press("Tab");
  const after = page.getByRole("button", { name: "After it" });
  assert(await after.evaluate((element) => element === document.activeElement), "Tab leaves");
  assert.equal(await ask.left(), 1);
  await text.focus();
  // The page may have a use for Esc, but not for the one that leaves the text.
  await page.evaluate(() => {
    document.addEventListener("keydown", ({ key }) => (document.title += ` ${key}`));
  });
  await type("a");
  await press("Escape");
  assert.equal(await ask.left(), 2);
  assert.equal(await page.title(), "A note");
  await text.focus();
  await press("Mod+k");
  assert.match(await page.title(), /k$/);
}

const pasted: { about: string; held: Record<string, string>; becomes: string; into?: string }[] = [
  {
    about: "a web page",
    held: {
      "text/html": `<meta charset="utf-8"><style>p { color: red }</style><h1>Offer</h1>
        <p>We <b>pay</b> <i>soon</i>, see <a href="https://a.example/x">this</a> and
        <a href="/inside">that</a>.<br>Second line</p><script>alert(1)</script>
        <h4>Small</h4><ul><li>one<ul><li>inner</li></ul></li><li><p>two</p><p>more</p></li></ul>
        <ol><li>first</li></ol><ul><li><input type="checkbox" checked> done</li>
        <li><input type="checkbox"> open</li></ul><img src="https://a.example/x.png">
        <blockquote>quoted</blockquote><p>&nbsp;</p><pre>a  b\n  c</pre>
        <table><tr><th>Name</th><th>Sum</th></tr><tr><td><p>Ines</p></td><td>2 * 3</td></tr></table>
        <a href="javascript:alert(1)">no</a><u>under</u> <code>x</code>`,
    },
    becomes:
      "## Offer\n\nWe **pay** *soon*, see [this](https://a.example/x) and that.\nSecond line\n\n" +
      "### Small\n\n- one\n- inner\n- two\n  more\n\n1. first\n\n- [x] done\n- [ ] open\n\nquoted\n\n" +
      "a  b\nc\n\nName\tSum\n\nInes\t2 * 3\n\nnounder x",
  },
  {
    about: "a document on the web",
    held: {
      "text/html": `<b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr"><span
        style="font-weight:400">Plan</span></h2><p dir="ltr"><span style="font-weight:700">Bold</span><span
        style="font-weight:400"> and </span><span style="font-style:italic">italic</span></p><br><ul><li
        dir="ltr" aria-level="1"><p role="presentation"><span>one</span></p></li><li aria-level="2"><p><span
        >two</span></p></li></ul><ul><li role="checkbox" aria-checked="true"><p><span>done</span></p></li>
        </ul></b>`,
    },
    becomes: "## Plan\n\n**Bold** and *italic*\n\n- one\n- two\n\n- [x] done",
  },
  {
    about: "a text program",
    held: {
      "text/html": `<html><body><!--StartFragment--><p class=MsoNormal>Hello<o:p></o:p></p>
        <p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span
        style='font-family:Symbol'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp; </span></span></span
        ><![endif]>one</p><p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span
        style='mso-list:Ignore'>1.<span>&nbsp; </span></span>first</p><p><o:p>&nbsp;</o:p></p
        ><!--EndFragment--></body></html>`,
    },
    becomes: "Hello\n\n- one\n\n1. first",
  },
  {
    about: "plain text of several lines",
    held: {
      "text/plain": "## Offer\n- one\n[x] done\n1) first\n**bold** line\nC:\\new \\\\server",
    },
    becomes: "## Offer\n\n- one\n\n- [x] done\n\n1. first\n\n**bold** line\nC:\\new \\\\\\server",
  },
  {
    about: "one line inside of another",
    held: { "text/plain": "# 5 *really*" },
    into: "Room",
    becomes: "Room# 5 *really*",
  },
  {
    about: "one paragraph goes on with the line",
    held: { "text/html": "<p>and <b>more</b></p>" },
    into: "- one ",
    becomes: "- oneand **more**",
  },
  {
    about: "blocks after a line",
    held: { "text/html": "<h2>Next</h2><ul><li>one</li></ul>" },
    into: "Before",
    becomes: "Before\n\n## Next\n\n- one",
  },
  {
    about: "code out of an editor for code",
    held: {
      "text/html": "<div><span>- one</span></div><div><span>- two</span></div>",
      "text/plain": "- one\n- two",
      "vscode-editor-data": "{}",
    },
    becomes: "- one\n- two",
  },
];
async function pastes({ open, is, paste, press, ask, type }: Note) {
  for (const { about, held, becomes, into = "" } of pasted) {
    await open(into);
    await paste(held);
    await is(becomes, about);
    await type("!");
    assert(/!\**$/.test(await ask.text()), `${about}: the cursor is behind it`);
    await press("Mod+z");
    await press("Mod+z");
    await is(into.trim(), `${about}, taken back`);
  }
  // From one note into another, with the keys. A mention stays one.
  const whole = `## Call\n\nWith ${ines} **now**\n\n- one\n- two\n\n- [x] done`;
  await open(whole);
  await press("Mod+a", "Mod+c", "ArrowRight", "Enter", "Enter", "Mod+v");
  await is(`${whole}\n\n${whole}`, "copied and pasted");

  await open("x".repeat(49_990));
  await paste({ "text/plain": "y".repeat(11) });
  assert.deepEqual(await ask.tooLong(), [50_001]);
  assert.equal((await ask.text()).length, 49_990);
  await paste({ "text/plain": "y".repeat(10) });
  assert.equal((await ask.text()).length, 50_000);
}

async function copies({ open, copied, press, ask, text }: Note) {
  await open(`With ${ines}\nand more\n\n- one\n- **two**\n\n- [x] done`);
  await press("Mod+a");
  const { plain, html } = await copied();
  assert.equal(plain, "With Ines Castell\nand more\n\none\ntwo\n\ndone");
  assert.match(html, /<ul[^>]*><li>one<\/li><li><strong>two<\/strong><\/li><\/ul>/);
  assert.match(html, /Ines Castell/);
  const chip = text.locator("[data-mention]");
  assert.equal(await chip.textContent(), "Ines Castell");
  await ask.rename("Ines Novak");
  await chip.filter({ hasText: "Ines Novak" }).waitFor();
}

async function takesIn({ open, is, type, press, ask, take, page, text }: Note) {
  // A colleague adds a line above, changes one and adds one below, while somebody writes.
  await open("one\n\ntwo\n\nthree");
  await type(" mine");
  await press("ArrowLeft", "ArrowLeft");
  await take("new\n\none\n\ntwo changed\n\nthree mine\n\nlast");
  await type("X");
  await is("new\n\none\n\ntwo changed\n\nthree miXne\n\nlast", "the cursor stayed");
  await press("Mod+z", "Mod+z", "Mod+z");
  await is("new\n\none\n\ntwo changed\n\nthree\n\nlast", "only their own words are taken back");
  for (let step = 0; step < 3; step++) await press("Shift+Mod+z");
  await is("new\n\none\n\ntwo changed\n\nthree miXne\n\nlast", "and come again");
  // The same line: the cursor stays between the same letters.
  await open("- a line that is long");
  await press("ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft");
  await take("- a new line that is long, yes");
  await type("X");
  await is("- a new line that is Xlong, yes", "in the same line");
  // Nothing was said to save for what came from outside.
  const saved = await ask.saved();
  await take("- else");
  assert.deepEqual(await ask.saved(), saved);
  // What is not saved is not lost: an empty line, a space at the end, and what was switched on.
  await open("one");
  await press("Enter", "Enter", "Mod+b");
  await take("zero\n\none");
  await type("two ");
  await take("zero\n\n0\n\none\n\n**two**");
  await type("three");
  await is("zero\n\n0\n\none\n\n**two three**", "bold, after a space");
  await take("");
  await is("", "nothing left");
  await type("again");
  await is("**again**".replaceAll("*", (await ask.text()).startsWith("*") ? "*" : ""), "and on");

  // In a long note the page does not move under the hands.
  const lines = Array.from({ length: 200 }, (_, at) => `Line ${String(at)}`);
  await open(lines.join("\n\n"));
  const place = () =>
    page.evaluate(() => {
      const range = getSelection()!.getRangeAt(0);
      const line = (range.startContainer.parentElement ?? document.body).closest("p")!;
      return [line.getBoundingClientRect().top, line.textContent] as const;
    });
  for (let step = 0; step < 20; step++) await press("ArrowUp");
  const before = await place();
  await take(["Above", "Above", ...lines.slice(0, 50), "Between", ...lines.slice(50)].join("\n\n"));
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50))),
  );
  const after = await place();
  assert.equal(after[1], before[1]);
  assert(Math.abs(after[0] - before[0]) <= 1, `moved from ${before[0]} to ${after[0]}`);
  assert(await text.evaluate((element) => element === document.activeElement));
}

/** Whoever is mentioned is one piece, and letters go before and behind it. */
async function mentions({ open, is, type, press, page }: Note) {
  await open(ines);
  await type("b");
  await is(`${ines}b`, "behind it");
  await press("ArrowLeft", "ArrowLeft");
  await type("a");
  await is(`a${ines}b`, "before it, with the arrows");
  // What is done within 0.7 seconds is taken back together.
  await page.waitForTimeout(800);
  await press("ArrowRight", "Backspace");
  await is("ab", "taken out as one piece");
  await press("Mod+z");
  await is(`a${ines}b`, "and back");
  await open(`- ${ines}\n- ${ines}${ines}`);
  await press("Backspace");
  await is(`- ${ines}\n- ${ines}`, "one of two");
  // For so long after it got the keyboard, the editor takes the start of the text for a mistake of
  // the browser.
  await page.waitForTimeout(250);
  await press("Home");
  await type("x ");
  await press("ArrowUp", "End", "Enter");
  await type("y");
  await is(`- ${ines}\n- y\n- x ${ines}`, "around the ends of lines");
}

/** A keyboard on the screen changes the text without keys, and so does one that puts a word right. */
async function withoutKeys({ open, is, page, press }: Note) {
  const say = (words: string) =>
    page.evaluate((words) => document.execCommand("insertText", false, words), words);
  // The browser asks first, and does it itself unless the page did.
  const enter = () =>
    page.evaluate(() => {
      const given = { inputType: "insertParagraph", bubbles: true, cancelable: true };
      if (document.activeElement!.dispatchEvent(new InputEvent("beforeinput", given)))
        document.execCommand("insertParagraph");
    });
  await open("- one\n- ");
  for (const letter of "Hallo") await say(letter);
  await page.evaluate(() => getSelection()!.modify("extend", "backward", "word"));
  await say("Hello");
  await say(" ");
  await is("- one\n- Hello", "a word put right");
  await enter();
  await say("two");
  await is("- one\n- Hello\n- two", "Enter");
  await enter();
  await enter();
  await say("- ");
  await say("three");
  await is("- one\n- Hello\n- two\n- three", "the end of a list, and typed signs");
  for (let step = 0; step < 6; step++) await press("Backspace");
  await is("- one\n- Hello\n- two", "all of it deleted again");
}

/** A letter that takes several keys. Only this browser lets a test do it. */
async function composes({ open, is, page, ask, type }: Note) {
  const keyboard = await page.context().newCDPSession(page);
  const compose = (text: string) =>
    keyboard.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await open("- one\n- ");
  for (const text of ["に", "にほ", "にほん"]) await compose(text);
  assert.equal(await ask.take("- zero\n- one"), false, "not in the middle of a letter");
  await keyboard.send("Input.insertText", { text: "日本" });
  await is("- one\n- 日本", "composed");
  assert.equal(await ask.take("- zero\n- one\n- 日本"), true);
  await type("!");
  await is("- zero\n- one\n- 日本!", "and on");
}

/** Typing with everything around it keeps every letter, whatever comes in between. */
async function losesNothing({ open, press, type, ask, take, text, tool }: Note) {
  await open("");
  let seed = 7;
  const chance = (most: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % most;
  };
  let count = 0;
  let theirs = 0;
  for (let step = 0; step < 250; step++) {
    const [move, times] = [chance(16), 1 + chance(4)];
    if (move < 7) {
      const word = `w${String(step)}${["", " ", ".", "* "][chance(4)]}`;
      count += word.replace(/[^a-z0-9]/g, "").length;
      await type(word);
    } else if (move < 9) await press("Enter");
    else if (move === 9) await press("Shift+Enter");
    else if (move === 10) await press(chance(2) ? "Mod+b" : "Mod+i");
    else if (move === 11) await tool(["List", "Heading", "Tick boxes"][chance(3)]!).click();
    else if (move === 12) for (let i = 0; i < times; i++) await press("ArrowLeft");
    else if (move === 13) for (let i = 0; i < times; i++) await press("ArrowUp");
    else if (move === 14) await press(chance(2) ? "End" : "ArrowDown");
    else {
      theirs++;
      await take(`§\n\n${await ask.text()}`);
    }
    // Enter makes lines, and a taken line stands above. No letter comes or goes otherwise.
    if (step % 10 === 9) {
      const now = (await ask.text()).replace(/^\d+\. /gm, "");
      const letters = now.replace(/^- \[x\]/gm, "").replace(/[^a-z0-9]/g, "").length;
      assert.equal(letters, count, `step ${String(step)}: ${now}`);
      const shown = (await text.innerText()).replace(/[^a-z0-9]/g, "");
      assert.equal(shown.length, count, `step ${String(step)}, on the page`);
    }
  }
  assert(theirs > 3);
}

/** In the longest note a letter comes as in any other. */
async function writesALot({ open, press, type, ask }: Note) {
  const line = `Some **words** with *signs* and ${ines}, then a few more to fill the line.`;
  const lines = Array.from({ length: Math.floor(49_900 / (line.length + 2)) }, () => line);
  await open(lines.join("\n\n"));
  for (let step = 0; step < 30; step++) await press("ArrowUp");
  await press("End");
  await type(" Here.");
  const now = await ask.text();
  assert.match(now, /\. Here\.\n/);
  assert.equal(now.replace(" Here.", ""), lines.join("\n\n"));
}

const checks = [
  ...[
    writes,
    typesStars,
    changesLines,
    splitsAtTheCursor,
    ticksAndTurns,
    leaves,
    pastes,
    copies,
    takesIn,
  ],
  ...[mentions, withoutKeys, losesNothing, writesALot],
  ...namingChecks,
];

async function checkNotes(
  where: string,
  browser: Browser,
  url: string,
  given: BrowserContextOptions,
) {
  const context = await browser.newContext(given);
  const page = await context.newPage();
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  page.on("pageerror", (error) => said.push(String(error)));
  await page.goto(`${url}/test/notes/index.html`);
  const note = await noteOn(page, !!given.isMobile);
  const isChromium = browser.browserType().name() === "chromium";
  for (const check of [...checks, ...(isChromium ? [composes] : [])]) {
    try {
      await check(note);
    } catch (error) {
      throw new Error(`${where}, ${check.name}`, { cause: error });
    }
  }
  assert.deepEqual(said, [], where);
  await context.close();
}

async function checkEngines(url: string, chromium: Browser) {
  const other = await webkit.launch();
  try {
    const results = await Promise.allSettled([
      checkNotes("chromium", chromium, url, {}),
      checkNotes("webkit", other, url, {}),
      checkNotes("webkit on a phone", other, url, devices["iPhone 15"]),
    ]);
    const failed = results.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
    if (failed.length) throw new AggregateError(failed, failed.map(String).join(", "));
  } finally {
    await other.close();
  }
}

export async function browserNotes(database: Postgres, chromium: Browser) {
  const dir = await builtWith("notes");
  try {
    const server = await launch(database, 0, undefined, undefined, { SNOWBLOCKS_WEB_DIR: dir });
    await checkEngines(server.url, chromium);
    await server.stop();
  } finally {
    rmSync(dir, { recursive: true });
  }
}
