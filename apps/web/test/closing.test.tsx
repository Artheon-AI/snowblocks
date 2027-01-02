import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { AskBeforeClosing } from "@/features/connections/ask-before-closing";

const native = vi.hoisted(() => {
  type Asked = (event: { preventDefault: () => void }) => void;
  return { asked: undefined as Asked | undefined, destroy: vi.fn(), stop: vi.fn() };
});
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    destroy: native.destroy,
    onCloseRequested: (asked: typeof native.asked) => {
      native.asked = asked;
      return Promise.resolve(native.stop);
    },
  }),
}));
afterEach(cleanup);

/** Somebody presses the button of the window. Says whether it stays. */
async function close() {
  const preventDefault = vi.fn();
  native.asked!({ preventDefault });
  await Promise.resolve();
  return preventDefault.mock.calls.length > 0;
}

async function quit() {
  const held = !window.dispatchEvent(new Event("snowblocks-quit", { cancelable: true }));
  await Promise.resolve();
  return held;
}

for (const request of [close, quit]) {
  it(`${request.name} asks only when something would be lost`, async () => {
    native.destroy.mockClear();
    render(<AskBeforeClosing />);
    expect(await request()).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // What a page does that has a file on its way.
    const hold = (event: Event) => event.preventDefault();
    window.addEventListener("beforeunload", hold);
    const user = userEvent.setup();
    expect(await request()).toBe(true);
    await user.click(await screen.findByRole("button", { name: "Keep it open" }));
    expect(native.destroy).not.toHaveBeenCalled();
    expect(await request()).toBe(true);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    expect(native.destroy).toHaveBeenCalledOnce();
    window.removeEventListener("beforeunload", hold);
  });
}
