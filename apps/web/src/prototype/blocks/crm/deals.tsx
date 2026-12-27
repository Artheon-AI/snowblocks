// PROTOTYPE ONLY. The page Deals: the pipeline as a board, and the same deals as a table.
import { Handshake, Plus } from "lucide-react";

import { Button } from "../../ui/button";
import { openWindow } from "./actions";
import { DealCard } from "./deal-card";
import { Nothing } from "./empty";
import { RecordsPage } from "./records-page";

export function Deals() {
  return (
    <RecordsPage
      page="deals"
      card={(row) => <DealCard row={row} />}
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
