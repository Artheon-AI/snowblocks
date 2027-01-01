import { useId, useRef, useState } from "react";

import { Alert } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { numbered } from "@/features/records/changes";
import { useUndoLast } from "@/features/records/messages";
import type { TeamProps } from "@/features/team/types";
import type { Problem } from "@/lib/api";
import { managesTeam } from "@/lib/roles";
import { Currencies } from "./settings/currencies";
import { Locked } from "./settings/pipeline";
import { useChangeSettings, useCrmSettings } from "./settings-query";
import { useTrashCount } from "./trash-window";
import { useUndoKeyIn } from "@/features/records/use-keys";

/** How the CRM works for everyone in the workspace. The Owner and Admins change it. */
export function CrmSettings({ people, trash }: { people: TeamProps; trash: () => void }) {
  const locked = !managesTeam(people.workspace.role);
  const box = useRef<HTMLDivElement>(null);
  const undo = useUndoLast();
  useUndoKeyIn(box, locked ? undefined : undo);
  const { data, isError, isFetching, refetch } = useCrmSettings(people);
  return (
    <div ref={box} className="flex flex-col gap-(--space-7)">
      {locked && <Locked />}
      {isError && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Alert>
            {data
              ? "Could not check the settings. They may be out of date."
              : "Could not load the settings."}
          </Alert>
          <Button
            variant="outline"
            className="max-sm:h-11"
            disabled={isFetching}
            focusableWhenDisabled
            onClick={() => void refetch()}
          >
            Retry
          </Button>
        </div>
      )}
      <Currencies {...{ people, locked }} />
      <Rule
        {...{ people, locked }}
        setting="won_makes_customer"
        title="Deals"
        label="Won makes the company a customer"
      />
      <Rule
        {...{ people, locked }}
        setting="creates_companies"
        title="New contacts"
        label="Create the company of a new contact"
      />
      <Trash open={trash} />
    </div>
  );
}

/** What is in the trash, and the way there. */
function Trash({ open }: { open: () => void }) {
  const id = useId();
  const count = useTrashCount();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        Trash
      </h2>
      <div className="surface-card flex min-h-(--item-h) items-center justify-between gap-3 rounded-xl px-(--space-4) py-(--space-2-5)">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">
            {count === undefined
              ? "What was deleted"
              : count === 0
                ? "Empty"
                : numbered(count, "thing")}
          </span>
          <span className="text-text-2">Kept for 30 days</span>
        </span>
        <Button
          id="open-trash"
          variant="outline"
          className="max-sm:h-11"
          disabled={count === 0}
          onClick={open}
        >
          Open
        </Button>
      </div>
    </section>
  );
}

/** Something that the CRM does by itself, or not. */
function Rule({
  people,
  locked,
  setting,
  title,
  label,
}: {
  people: TeamProps;
  locked: boolean;
  setting: "won_makes_customer" | "creates_companies";
  title: string;
  label: string;
}) {
  const settings = useCrmSettings(people);
  const { send, changed } = useChangeSettings(people);
  const id = useId();
  /** What they chose, until the instance has it. */
  const [chosen, setChosen] = useState<boolean>();
  const [failure, setFailure] = useState<Problem>();
  const is = chosen ?? settings.data?.[setting];

  async function choose(next: boolean) {
    if (chosen !== undefined) return;
    setChosen(next);
    setFailure(undefined);
    const why = await send({ [setting]: next });
    setChosen(undefined);
    setFailure(why);
    if (!why) changed("the settings of the CRM", () => send({ [setting]: !next }));
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        {title}
      </h2>
      <div className="surface-card flex min-h-[calc(var(--item-h)+4px)] flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-(--space-4) py-(--space-2-5)">
        <span id={`${id}-label`} className="min-w-0 flex-1">
          {label}
        </span>
        {is === undefined ? (
          !settings.isError && <span aria-hidden className="skeleton h-3 w-8 rounded-xs" />
        ) : (
          <Switch
            aria-labelledby={`${id}-label`}
            checked={is}
            disabled={locked}
            onCheckedChange={(next) => void choose(next)}
          />
        )}
      </div>
      {failure && (
        <Alert>
          {failure === "forbidden"
            ? "Only the Owner and Admins can change this."
            : "Could not confirm that this is saved. Try again."}
        </Alert>
      )}
    </section>
  );
}
