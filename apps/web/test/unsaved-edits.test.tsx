import { Dialog } from "@base-ui/react/dialog";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { WorkspaceBlocks } from "../src/components/station/blocks";
import { EditBlock } from "../src/components/station/edit-block";
import type { Edit } from "../src/components/station/pending";
import { UnsavedEdits } from "../src/components/station/unsaved-edits";
import type { Block } from "../src/sync/types";

afterEach(cleanup);

const block: Block = {
  ...{ block_id: "a", version: 3, name: "CRM", destination: "https://crm.example/" },
  ...{ paint: "blue", glyph: null },
};
const edit = (id: string, more: Partial<Edit>): Edit => ({
  ...{ id, block_id: "a", before: block, version: 3, seen: [], state: "sending" },
  ...{ set: { name: id }, saw: { name: ["CRM"] } },
  ...more,
});

// After a restore the page asks again about everything that its answers had said was saved.
// Several of those edits can be to one block.
it("says one thing about a block, and nothing once that is settled", () => {
  const retry = vi.fn();
  const notices = (edits: Edit[], reviewed?: Edit) => (
    <UnsavedEdits
      list={
        {
          ...{ edits, retry, blocks: [block], arranging: [], restored: false, undone: [] },
        } as unknown as WorkspaceBlocks
      }
      workspace={{ workspace_id: "w", membership_id: "m", name: "North", role: "owner" }}
      review={() => {}}
      reviewed={reviewed}
    />
  );
  const [one, two] = [
    edit("one", { retried: true, lost: true, state: "unknown" }),
    edit("two", { retried: true, lost: true, state: "waiting" }),
  ];
  const { rerender } = render(notices([one, two]));
  expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual([
    "Changes to CRM",
  ]);
  // The one that the other waits for. Trying the other one again would do nothing.
  screen.getByRole("button", { name: "Try again" }).click();
  expect(retry.mock.calls).toEqual([["one"]]);
  // The form says it already.
  rerender(notices([one, two], one));
  expect(screen.queryAllByRole("region")).toEqual([]);
  rerender(notices([one, two]));
  // What was refused is another matter, with its own notice beside it.
  const refused = edit("one", { state: "refused", problem: "restored" });
  rerender(notices([refused, two]));
  expect(screen.getAllByRole("region")).toHaveLength(2);
  rerender(notices([]));
  expect(screen.queryAllByRole("region")).toEqual([]);
});

// The list shows what someone saves before it is saved. That is not what the block was called.
it("keeps what someone typed when the block is removed while it is being saved", () => {
  const form = (edits: Edit[], blocks: Block[]) => (
    <Dialog.Root open>
      <Dialog.Portal>
        <EditBlock
          opened={block}
          list={{ edits, blocks, saved: blocks } as unknown as WorkspaceBlocks}
          workspace={{ workspace_id: "w", membership_id: "m", name: "North", role: "owner" }}
          close={() => {}}
          editing="Clients"
          setEditing={() => {}}
          finalFocus={() => null}
        />
      </Dialog.Portal>
    </Dialog.Root>
  );
  const { rerender } = render(form([edit("Clients", {})], [{ ...block, name: "Clients" }]));
  rerender(form([edit("Clients", { state: "refused", problem: "block_unavailable" })], []));
  screen.getByText("CRM was removed from North.");
  expect(screen.getByRole("alert").textContent).toBe("You can still copy your changes.");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Clients");
});
