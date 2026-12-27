// PROTOTYPE ONLY. What a card of the board shows, for the view that is open. The company, the name
// and what is wrong with a deal always show.
import { Columns3 } from "lucide-react";

import { useTweak } from "../../tweaks";
import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { cardChoices, useCardFields } from "./deal-card";
import type { Data } from "./model";
import { Pick } from "./pickers";
import type { ViewState } from "./view-state";

export function CardFields({ data, state }: { data: Data; state: ViewState }) {
  const look = useTweak("crmCard");
  const { card } = state.view;
  const shown = useCardFields(card);
  const choices = cardChoices(data).map((field) => ({ id: field.id, name: field.name }));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="What a card shows"
            title="What a card shows"
            className="max-sm:hidden"
          />
        }
      >
        <Columns3 />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 gap-0 p-1">
        <Pick
          key={look}
          many
          search
          placeholder="Show on a card"
          choices={choices}
          value={shown}
          // In the order of the fields, so that every card reads the same.
          onPick={(ids) =>
            state.change({
              card: choices.map((choice) => choice.id).filter((id) => ids.includes(id)),
            })
          }
        />
        {card && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 justify-start font-normal text-text-2"
            onClick={() => state.change({ card: undefined })}
          >
            The usual fields
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
