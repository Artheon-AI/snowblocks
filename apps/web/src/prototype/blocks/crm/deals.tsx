// PROTOTYPE ONLY. The page Deals: the pipeline as a board, and the same deals as a table.
import { Handshake, MoreHorizontal, Plus, Settings2, ChartColumn, Trash2 } from "lucide-react";

import { go } from "../../nav";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { openWindow } from "./actions";
import { DealsBoard, valuesFor } from "./deals-board";
import { Nothing } from "./empty";
import { RecordsPage } from "./records-page";
import { useView } from "./view-state";

export function Deals() {
  const { view } = useView("deals");
  const start = () => {
    const { stage, ...values } = valuesFor(view.filters);
    openWindow("new-deal", {
      values:
        stage === "won" || stage === "lost" ? values : { ...values, ...(stage ? { stage } : {}) },
    });
  };
  return (
    <RecordsPage
      page="deals"
      board={(props) => <DealsBoard {...props} />}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="More for deals" />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => openWindow("pipeline")}>
                  <Settings2 />
                  Stages and reasons
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => go("b/crm/results")}>
                  <ChartColumn />
                  Results
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openWindow("trash")}>
                  <Trash2 />
                  Trash
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" aria-label="New deal" className="ml-1" onClick={start}>
            <Plus data-icon="inline-start" />
            <span className="@max-lg:hidden">New deal</span>
          </Button>
        </>
      }
      empty={
        <Nothing
          icon={<Handshake />}
          title="Add the first deal"
          text="A deal is something you hope to sell, with a value and a next step."
        >
          <Button onClick={() => openWindow("new-deal")}>
            <Plus data-icon="inline-start" />
            New deal
          </Button>
        </Nothing>
      }
    />
  );
}
