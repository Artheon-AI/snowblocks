import { CalendarClock, Check, Trash2, UserRound, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PickDay } from "@/features/records/pick-day";
import { PickOne } from "@/features/records/picker";
import { useSource } from "@/features/records/source";
import { Tool } from "@/features/records/table/ticked";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import { useColumn } from "@/sync/records/use-records";

const Rule = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-hair-2" />;
/** On a narrow page the marks say it alone. */
const hides = "@max-lg:hidden";
const at = (column: string) => ({ kind: "task", column });

/** What can be done with the tasks that are ticked, each as one change. It lies over the foot of the page. */
export function TickedBar({
  count,
  send,
  clear,
}: {
  count: number;
  /** Does it with all of them. It gives the ID of that. */
  send: (does: (ids: string[]) => string | undefined) => void;
  clear: () => void;
}) {
  const { records } = useSource();
  const owner = useColumn(records, at("owner"));
  // One change has no more records, and nobody changes only a part of what they ticked.
  const isOff = count > MOST_AT_ONCE;
  const tasks = (ids: string[]) => ids.map((id) => ({ kind: "task", id }));
  const press = {
    ...({ variant: "tool", size: "sm", disabled: isOff, focusableWhenDisabled: true } as const),
    ...{ className: "px-2 max-sm:size-11" },
    ...(isOff && { "aria-describedby": "too-many" }),
  };
  return (
    <div className="pointer-events-none @container absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3">
      <div
        role="toolbar"
        aria-label="Selected tasks"
        // In a narrow window the messages stand above it.
        data-ticked-bar=""
        className="surface-pop pointer-events-auto flex max-w-full pop-in items-center gap-0.5 rounded-xl p-1 max-sm:gap-0"
      >
        <span className="flex flex-col px-2">
          <span role="status" className="font-medium whitespace-nowrap tabular-nums">
            {count.toLocaleString("en")} selected
          </span>
          {isOff && (
            <span id="too-many" role="status" className="text-xs text-pretty text-text-2">
              Up to {MOST_AT_ONCE} can be changed at once
            </span>
          )}
        </span>
        <Rule />
        <Button
          {...press}
          aria-label="Done"
          title="Done"
          onClick={() => send((ids) => records.completeAll(tasks(ids)))}
        >
          <Check aria-hidden /> <span className={hides}>Done</span>
        </Button>
        <Tool icon={CalendarClock} label="Postpone" className="w-60" {...{ isOff, hides }}>
          {(close) => (
            <PickDay
              label="Due day"
              value=""
              pick={(day) => {
                close();
                send((ids) => records.editAll(ids, at("due"), day));
              }}
            />
          )}
        </Tool>
        {owner && (
          <Tool icon={UserRound} label="Assign" className="w-60" {...{ isOff, hides }}>
            {(close) => (
              <PickOne
                is={owner.is}
                label="Owner"
                choose={(person) => {
                  close();
                  send((ids) => records.editAll(ids, at("owner"), person));
                }}
              />
            )}
          </Tool>
        )}
        <Button
          {...press}
          aria-label="Delete"
          title="Delete"
          onClick={() => send((ids) => records.deleteAll(tasks(ids), "tasks", true))}
        >
          <Trash2 aria-hidden /> <span className={hides}>Delete</span>
        </Button>
        <Rule />
        <Button
          variant="tool"
          size="icon-sm"
          aria-label="Clear the selection"
          title="Clear the selection  Esc"
          onClick={clear}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
}
