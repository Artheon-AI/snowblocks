import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BlockFields } from "../src/features/blocks/block-fields";
import { BlockMark } from "../src/features/blocks/block-mark";
import type { Block } from "../src/sync/types";

afterEach(cleanup);

type Look = Pick<Required<Block>, "name" | "app" | "paint" | "glyph">;
const look = (more: Partial<Look>): Look => ({
  ...{ name: "Wiki", app: "notion", paint: "blue", glyph: "logo", ...more },
});
/** The logo it shows, or its text. Without a build a small logo is a part of the page. */
function seen(block: Look) {
  const { container } = render(<BlockMark block={block} />);
  return container.querySelector("img")?.getAttribute("src") ?? container.textContent;
}

it("shows the logo of the app, whatever the block is called", () => {
  expect(seen(look({}))).toMatch(/^data:image\/svg/);
  expect(seen(look({ app: "attio", name: "Sales" }))).toMatch(/attio\.png/);
  expect(seen(look({ glyph: null }))).toBe("W");
});

it("shows the first letter for what only a newer version knows", () => {
  expect(seen(look({ app: "made-tomorrow" }))).toBe("W");
  expect(seen(look({ app: null, glyph: "comet" as Look["glyph"] }))).toBe("W");
});

it("offers the logo first, and a colour only for the letter and the symbols", () => {
  const form = (app: Look["app"], glyph: Look["glyph"]) => (
    <BlockFields
      details={{ name: "Wiki", destination: "https://app.notion.com/", paint: "blue", glyph }}
      app={app}
      change={change}
      readOnly={false}
    />
  );
  const change = vi.fn();
  const names = () =>
    screen.getAllByRole("radio").map((radio) => radio.getAttribute("aria-label") ?? "");
  const { rerender } = render(form("notion", "logo"));
  expect(names().slice(0, 3)).toEqual(["Notion logo", "First letter", "Contacts"]);
  expect(screen.queryByRole("group", { name: "Colour" })).toBeNull();

  rerender(form("notion", "mail"));
  expect(screen.getByRole("group", { name: "Colour" })).toBeTruthy();
  screen.getByRole("radio", { name: "Notion logo" }).click();
  expect(change.mock.calls).toEqual([["glyph", "logo"]]);

  rerender(form(null, null));
  expect(names()[0]).toBe("First letter");
});
