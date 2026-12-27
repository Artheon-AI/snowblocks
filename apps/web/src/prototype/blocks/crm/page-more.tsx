// PROTOTYPE ONLY. What can be done with everything on a page: bringing records in, taking them out,
// and what was deleted or is there twice. It stands in the menu at the end of the page's toolbar.
import { ClipboardPaste, Copy, Download, FileUp, History, Trash2 } from "lucide-react";

import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from "../../ui/dropdown-menu";
import { openWindow } from "./actions";
import { exportRows } from "./bulk";
import { pairsIn } from "./duplicates";
import { KIND_NAME, kindOnPage, useCrm, type PageId } from "./model";
import { rowsFor } from "./query";
import { useView } from "./view-state";

const Count = ({ children }: { children: number }) => (
  <span className="ml-auto text-text-2 tabular-nums">{children}</span>
);

export function PageMore({ page }: { page: PageId }) {
  const data = useCrm();
  const { view, saved, search, only } = useView(page);
  const kind = kindOnPage(page, data);
  const list = page.startsWith("list-") ? page.slice(5) : undefined;
  const { many } = KIND_NAME[kind];
  const twins = kind === "deal" || list ? [] : pairsIn(data).filter((pair) => pair.a.kind === kind);
  const gone = Object.values(data.records).filter((rec) => rec.deleted && !rec.merged).length;
  const ask = { kind, ...(list ? { list } : {}) };
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem data-changes onClick={() => openWindow("import", ask)}>
          <FileUp /> Import a file
        </DropdownMenuItem>
        <DropdownMenuItem data-changes onClick={() => openWindow("paste", ask)}>
          <ClipboardPaste /> Paste several
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() =>
            exportRows(
              data,
              rowsFor(data, view, only || view.layout === "board" ? search : ""),
              view.columns,
              kind,
              `${list ? (data.lists[list]?.name ?? many) : many}, ${saved.name}`,
            )
          }
        >
          <Download /> Export this view
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {!list && (
        <DropdownMenuGroup>
          <DropdownMenuSeparator />
          {kind !== "deal" && (
            <DropdownMenuItem data-changes onClick={() => openWindow("duplicates", { kind })}>
              <Copy /> Duplicates
              {twins.length > 0 && <Count>{twins.length}</Count>}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem data-changes onClick={() => openWindow("imports")}>
            <History /> Past imports
          </DropdownMenuItem>
          <DropdownMenuItem data-changes onClick={() => openWindow("trash")}>
            <Trash2 /> Trash
            {gone > 0 && <Count>{gone}</Count>}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      )}
    </>
  );
}
