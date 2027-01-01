import { useState } from "react";

import { called, PersonName, PersonPicture } from "@/components/person";
import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { sayLeft, totalOf } from "./left-behind";
import { LeavingWindow } from "./leaving-window";
import { useLeft } from "./queries";
import type { Member, TeamProps } from "./types";

type Left = NonNullable<ReturnType<typeof useLeft>["data"]>[number];

/**
 * Whoever left while nobody took over what they had, below the members. However that came about,
 * an Owner or Admin sees it here on every machine, and hands it over.
 */
export function WhoLeft({
  members,
  focusHeading,
  handed,
  ...props
}: TeamProps & {
  members: Member[];
  focusHeading: () => HTMLElement | null;
  /** All of it has somebody now. */
  handed: (from: Left, to?: Member) => void;
}) {
  const all = useLeft(props);
  const [giving, setGiving] = useState<Left>();
  if (all.isError && !all.data)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hair py-(--space-3)">
        <p role="alert">Could not check whether somebody left records.</p>
        <Button
          className="max-sm:h-11"
          variant="outline"
          disabled={all.isFetching}
          focusableWhenDisabled
          onClick={() => void all.refetch()}
        >
          Retry
        </Button>
      </div>
    );
  return (
    <>
      {!!all.data?.length && (
        <ul aria-label="Left" className="divide-y divide-hair border-t border-hair">
          {all.data.map((one) => (
            <li
              key={one.account_id}
              className="flex min-h-(--item-h) flex-wrap items-center gap-x-3 gap-y-2 py-(--space-2-5)"
            >
              <PersonPicture person={one} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <PersonName person={one} className="font-medium" />
                  <span className="shrink-0 text-text-2">Left</span>
                </p>
                <p className="text-xs text-text-2">
                  {sayLeft(one.counts)} {totalOf(one.counts) === 1 ? "is" : "are"} still theirs
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="max-sm:h-11"
                aria-label={`Hand over what ${called(one)} left`}
                onClick={() => setGiving(one)}
              >
                Hand over
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AlertDialog
        open={!!giving}
        onOpenChange={(open) => {
          if (!open) setGiving(undefined);
        }}
      >
        {giving && (
          // The row with the button can be gone.
          <AlertDialogContent finalFocus={() => focusHeading() ?? true}>
            <LeavingWindow
              {...props}
              {...{ leaver: giving, members }}
              done={(heir) => {
                handed(giving, heir);
                setGiving(undefined);
              }}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
