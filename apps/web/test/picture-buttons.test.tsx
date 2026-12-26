import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import { PictureButtons, type PictureChange } from "@/components/picture-buttons";
import type { Problem } from "@/lib/api";

afterEach(cleanup);

const file = (type: string, content: BlobPart = "photo") => new File([content], "file", { type });
/** "photo" and "other" in Base64. */
const [first, second] = ["cGhvdG8=", "b3RoZXI="];

/** The buttons beside a photo, and an instance that answers what the test says, one after another. */
function show(photo: string | null, answers: (Problem | undefined)[] = []) {
  const sent: PictureChange[] = [];
  let looked = 0;
  const { container } = render(
    <PictureButtons
      what="photo"
      picture={photo}
      save={async (change) => {
        sent.push(change);
        return answers.shift();
      }}
      look={async () => {
        looked++;
      }}
      leave={() => undefined}
    />,
  );
  const input = container.querySelector("input")!;
  // What the window of the system offers is only a hint, and any file can be chosen there.
  const choose = (chosen: File) => userEvent.upload(input, chosen, { applyAccept: false });
  const says = (text: RegExp) =>
    waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(text));
  return { sent, choose, says, looked: () => looked };
}

it("sends a file with the photo that it replaces, and looks at what is there then", async () => {
  const { sent, choose, looked } = show("before");
  await choose(file("image/webp"));
  await screen.findByText("The photo is saved.");
  expect(sent).toEqual([{ from: "before", image: first }]);
  expect(looked()).toBe(1);
});

it("sends nothing that the instance would refuse anyway", async () => {
  const { sent, choose, says } = show(null);
  await choose(file("image/svg+xml"));
  await says(/^Choose a PNG, JPEG or WebP image/);
  await choose(file("image/png", new Uint8Array(5 * 1024 * 1024 + 1)));
  await says(/more than 5 MB/);
  expect(sent).toEqual([]);
});

it.each([
  ["invalid_picture", /still PNG, JPEG or WebP image/],
  ["picture_too_many_pixels", /more than 25 million pixels, or a side longer than 16,384/],
  ["picture_changed", /changed meanwhile/],
] as const)("says why it was refused: %s", async (problem, text) => {
  const { choose, says } = show("before", [problem]);
  await choose(file("image/png"));
  await says(text);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("repeats the same change after a lost answer, and forgets it once another file is chosen", async () => {
  const { sent, choose, says } = show("before", ["unknown", "unknown"]);
  await choose(file("image/png"));
  await says(/^Could not confirm the change/);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toEqual(sent[0]);
  await says(/^Could not confirm the change/);
  await choose(file("image/png", "other"));
  await screen.findByText("The photo is saved.");
  expect(sent[2]).toEqual({ from: "before", image: second });
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it.each(["this one", "someone else"])(
  "hands on the keyboard when %s takes the button to remove a photo away",
  async (who) => {
    let left = 0;
    const buttons = (photo: string | null) => (
      <PictureButtons
        what="photo"
        picture={photo}
        save={async () => undefined}
        look={async () => rerender(buttons(null))}
        leave={() => left++}
      />
    );
    const { rerender } = render(buttons("before"));
    const remove = screen.getByRole("button", { name: "Remove the photo" });
    if (who === "this one") await userEvent.click(remove);
    else {
      remove.focus();
      rerender(buttons(null));
    }
    const upload = await screen.findByRole("button", { name: "Upload a photo" });
    expect(document.activeElement).toBe(upload);
    // The whole row can go too, as for someone who is no administrator any more.
    expect(left).toBe(0);
    cleanup();
    expect(left).toBe(1);
  },
);

it("keeps the keyboard when trying again takes its own button away", async () => {
  const { choose, says } = show("before", ["unknown"]);
  await choose(file("image/png"));
  await says(/^Could not confirm the change/);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("The photo is saved.");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change the photo" }));
});
