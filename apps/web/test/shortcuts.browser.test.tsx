import { userEvent } from "vitest/browser";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render } from "vitest-browser-react";

import { useUndoKey } from "@/features/native-blocks/crm/use-keys";
import { useShortcuts } from "@/features/shell/use-shortcuts";

afterEach(() => cleanup());

const nothing = () => {};
function Page({ search, undo }: { search: () => void; undo: () => void }) {
  useShortcuts({ off: false, search, settings: nothing, step: nothing, home: nothing });
  useUndoKey(undo);
  return null;
}

test("the keys work while a list on the page is read again, and not on a page that is left", async () => {
  const [search, undo] = [vi.fn(), vi.fn()];
  const page = (isReading: boolean, isLeft: boolean) => (
    <div inert={isLeft}>
      <Page {...{ search, undo }} />
      <div id="sheet">
        <ul inert={isReading} />
      </div>
    </div>
  );
  const { rerender } = await render(page(true, false));
  await userEvent.keyboard("{Control>}k{/Control}{Control>}z{/Control}");
  expect(search).toHaveBeenCalledTimes(1);
  expect(undo).toHaveBeenCalledTimes(1);
  await rerender(page(false, true));
  await userEvent.keyboard("{Control>}k{/Control}{Control>}z{/Control}");
  expect(search).toHaveBeenCalledTimes(1);
  expect(undo).toHaveBeenCalledTimes(1);
});
