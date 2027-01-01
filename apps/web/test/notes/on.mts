import assert from "node:assert/strict";

import type { Page } from "playwright";

import type { Asked } from "./asked.ts";

type Ask = {
  [Name in keyof Asked]: (...given: Parameters<Asked[Name]>) => Promise<ReturnType<Asked[Name]>>;
};
/** The note on this page, and what somebody does with it. */
export async function noteOn(page: Page, isPhone: boolean) {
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
      for (const key of keys) {
        // In WebKit on a Mac, Home and End scroll the page and leave the cursor in place.
        if (process.platform === "darwin" && (key === "Home" || key === "End"))
          await keyboard.press(key === "Home" ? "Meta+ArrowLeft" : "Meta+ArrowRight");
        else await keyboard.press(key.replace("Mod", mod));
      }
    },
    type: (words: string) => keyboard.type(words),
    tap: (...[place]: Parameters<typeof text.click>) =>
      isPhone ? text.tap(place) : text.click(place),
  };
}
export type Note = Awaited<ReturnType<typeof noteOn>>;
