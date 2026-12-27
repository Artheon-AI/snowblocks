import { Dialog } from "@base-ui/react/dialog";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { FormWindow } from "@/components/form-window";
import "@/styles/globals.css";

afterEach(() => {
  delete document.documentElement.dataset["desktop"];
});

it("keeps a tall form clear of the buttons that macOS draws in a small window", async () => {
  document.documentElement.dataset["desktop"] = "macos";
  await page.viewport(400, 480);
  await render(
    <Dialog.Root open>
      <Dialog.Portal>
        <FormWindow title="Edit Sales">
          <div className="h-200 shrink-0">A long form</div>
        </FormWindow>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  const { top, bottom } = page.getByRole("dialog").element().getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(40);
  expect(bottom).toBeLessThanOrEqual(480);
});
