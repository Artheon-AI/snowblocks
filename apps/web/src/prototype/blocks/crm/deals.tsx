// PROTOTYPE ONLY. The page Deals: the pipeline as a board, and the same deals as a table.
import { Handshake, MoreHorizontal, Plus, Settings2, ChartColumn } from "lucide-react";

import { go, useManages } from "../../nav";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { openWindow } from "./actions";
import { DealsBoard, valuesFor } from "./deals-board";
import { Nothing } from "./empty";
import { PageMore } from "./page-more";
import { RecordsPage } from "./records-page";
import { useView } from "./view-state";

export function Deals() {
  const manages = useManages();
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
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                {manages && (
                  <DropdownMenuItem onClick={() => openWindow("pipeline")}>
                    <Settings2 />
                    Stages and reasons
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => go("b/crm/results")}>
                  <ChartColumn />
                  Results
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator data-changes />
              <PageMore page="deals" />
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            data-changes
            size="sm"
            aria-label="New deal"
            className="ml-1 @max-lg:w-(--ctl-sm) @max-lg:px-0 @max-lg:has-data-[icon=inline-start]:pl-0"
            onClick={start}
          >
            <Plus data-icon="inline-start" />
            <span className="@max-lg:hidden">New deal</span>
          </Button>
        </>
      }
      empty={
        <Nothing
          icon={<Handshake />}
          title="No deals yet"
          text="A deal is something you can win or lose for money."
        >
          <Button data-changes onClick={() => openWindow("new-deal")}>
            <Plus data-icon="inline-start" />
            New deal
          </Button>
        </Nothing>
      }
    />
  );
}
