import { Dialog } from "@base-ui/react/dialog";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { EditBlock } from "../src/features/blocks/edit-block";
import { RemoveBlock } from "../src/features/blocks/remove-block";
import { UnsavedEdits } from "../src/features/blocks/unsaved-edits";
import { AlertDialog } from "../src/components/ui/alert-dialog";
import type { Block } from "../src/sync/types";
import type { Edit } from "../src/sync/work";
import type { WorkspaceBlocks } from "../src/features/blocks/use-blocks";

afterEach(cleanup);

const block: Block = {
  ...{ block_id: "a", version: 3, name: "Sales", destination: "https://sales.example/" },
  ...{ paint: "blue", glyph: null, personal: false },
};
const edit = (id: string, more: Partial<Edit>): Edit => ({
  ...{ id, block_id: "a", before: block, version: 3, seen: [], state: "sending" },
  ...{ set: { name: id }, saw: { name: ["Sales"] } },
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
    "Changes to Sales",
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
  screen.getByText("Sales was removed from North.");
  expect(screen.getByRole("alert").textContent).toBe("You can still copy your changes.");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Clients");
});

const mine: Block = { ...block, name: "Doctor", personal: true };
const everyones: Block = { ...mine, version: 4, personal: false };

// They shared it on another device meanwhile. Nobody else may see what was typed before that
// unless they are asked again.
it("asks again before what was typed for a block of one's own goes to everyone", () => {
  const send = vi.fn(() => "sent");
  const form = (role: "owner" | "editor", live: Block, edits: Edit[] = [], editing?: string) => (
    <Dialog.Root open>
      <Dialog.Portal>
        <EditBlock
          opened={mine}
          list={{ edits, blocks: [live], saved: [live], edit: send } as unknown as WorkspaceBlocks}
          workspace={{ workspace_id: "w", membership_id: "m", name: "North", role }}
          close={() => {}}
          editing={editing}
          setEditing={() => {}}
          finalFocus={() => null}
        />
      </Dialog.Portal>
    </Dialog.Root>
  );
  const typed = edit("Divorce", {
    ...{ before: mine, state: "refused", problem: "block_changed", saw: { name: ["Doctor"] } },
  });
  const { rerender } = render(form("owner", mine, [typed], "Divorce"));
  screen.getByRole("button", { name: "Save" });
  expect(screen.queryByText(/everyone/i)).toBeNull();
  rerender(form("owner", everyones, [typed], "Divorce"));
  expect(screen.getByRole("alert").textContent).toBe(
    "Everyone in North has this block now, and would see your changes.",
  );
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Divorce");
  screen.getByRole("button", { name: "Save for everyone" }).click();
  expect(send).toHaveBeenCalledWith(
    everyones,
    { name: "Divorce" },
    { name: ["Doctor"] },
    "Divorce",
  );
  // Whoever lost the role since cannot change it any more.
  rerender(form("editor", everyones, [typed], "Divorce"));
  screen.getByText("Only the Owner and Admins can edit blocks in North.");
  expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
});

it("asks again before a block that everyone has now is removed", () => {
  const send = vi.fn(() => Promise.resolve("unknown"));
  const question = (block: Block) => (
    <AlertDialog open>
      <RemoveBlock
        {...{ block, pending: false, setPending: () => {}, removed: () => {} }}
        list={{ edits: [], remove: send } as unknown as WorkspaceBlocks}
        workspace={{ workspace_id: "w", membership_id: "m", name: "North", role: "owner" }}
        finalFocus={() => null}
      />
    </AlertDialog>
  );
  const { rerender } = render(question(mine));
  screen.getByRole("button", { name: "Remove" });
  rerender(question(everyones));
  expect(screen.getByRole("alert").textContent).toBe("Everyone in North has this block now.");
  screen.getByRole("button", { name: "Remove for everyone" });
});
