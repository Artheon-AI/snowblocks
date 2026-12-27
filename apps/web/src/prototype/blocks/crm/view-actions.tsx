// PROTOTYPE ONLY. What can be done with a saved view. The open tab has it under its
// name, and every tab under a right press.
import { Copy, Eye, EyeOff, PencilLine, Pin, Trash2 } from "lucide-react";

import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from "../../ui/dropdown-menu";
import { openWindow, told } from "./actions";
import { addView, commit, crm, saveView, setConfig, type View } from "./model";
import { viewsOf } from "./schema";
import { rememberView } from "./view-state";

/** The view its page opens with. */
export const firstOf = (page: string): View | undefined => {
  const views = viewsOf(crm(), page);
  return views.find((view) => view.id === crm().config.all.first?.[page]) ?? views[0];
};

export function duplicateView(view: View, name = `${view.name}, copy`): void {
  const { id: _id, order: _order, ready: _ready, ...rest } = view;
  rememberView(view.page, addView({ ...rest, name, scope: "mine" }));
}

function removeView(view: View): void {
  const id = commit(`Deleted the view ${view.name}`, (change) => {
    if (change.all("views")[view.id]) change.drop("views", view.id);
    const { all } = change.all("config");
    if (view.ready) change.set("config", "all", { ...all, gone: [...(all.gone ?? []), view.id] });
  });
  const first = firstOf(view.page);
  if (first) rememberView(view.page, first.id);
  told(`${view.name} is deleted`, id, "Everything it showed is still here.");
}

/** Put a view elsewhere among the tabs, for everyone. The page still opens with the one it did. */
export function moveView(page: string, id: string, to: number): void {
  const ids = viewsOf(crm(), page).map((view) => view.id);
  const next = ids.filter((one) => one !== id).toSpliced(to, 0, id);
  if (next.join() === ids.join()) return;
  const { first, viewOrder } = crm().config.all;
  const opens = firstOf(page);
  setConfig("Moved a view", {
    viewOrder: { ...viewOrder, [page]: next },
    ...(opens ? { first: { ...first, [page]: opens.id } } : {}),
  });
}

/** For the content of a menu. `view` is the saved one. */
export function ViewActions({ view, only }: { view: View; only: boolean }) {
  const first = firstOf(view.page)?.id === view.id;
  const mine = view.scope === "mine";
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem
          data-changes={mine ? undefined : true}
          onClick={() => openWindow("view", { view: view.id, page: view.page })}
        >
          <PencilLine /> Rename
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => duplicateView(view)}>
          <Copy /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem
          data-changes
          disabled={first}
          onClick={() =>
            told(
              `${view.name} is the default view`,
              setConfig("Changed the first view", {
                first: { ...crm().config.all.first, [view.page]: view.id },
              }),
            )
          }
        >
          <Pin /> {first ? "Default view" : "Make default"}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-changes
          onClick={() =>
            told(
              mine ? `Everyone sees ${view.name}` : `Only you see ${view.name}`,
              saveView({ ...view, scope: mine ? "everyone" : "mine" }),
            )
          }
        >
          {mine ? <Eye /> : <EyeOff />} {mine ? "Share with everyone" : "Only for me"}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator data-changes={mine ? undefined : true} />
      <DropdownMenuGroup>
        <DropdownMenuItem
          data-changes={mine ? undefined : true}
          variant="destructive"
          disabled={only}
          onClick={() => removeView(view)}
        >
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}
