import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Alert } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { TeamProps } from "@/features/team/types";
import { ask, privateRequest, type Problem } from "@/lib/api";
import { managesTeam } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import { Unit } from "@/features/workspace/units";
import { crmSettings, useCrmSettings } from "./settings-query";
import { useTrashCount } from "./trash-window";

/** How the CRM works for everyone in the workspace. The Owner and Admins change it. */
export function CrmSettings({ people, trash }: { people: TeamProps; trash: () => void }) {
  const { client, actor, workspace, signedOut } = people;
  const id = useId();
  return (
    <>
      <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
        <h2 id={id} className="type-title w-fit text-lg">
          Currencies
        </h2>
        <dl className="surface-card rounded-xl px-(--space-4)">
          <Unit setting="currency" {...{ client, actor, signedOut, workspace }} />
        </dl>
      </section>
      <NewContacts {...people} />
      <Trash open={trash} />
    </>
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
              ? "Deleted records"
              : count === 0
                ? "Empty"
                : `${count.toLocaleString("en")} ${count === 1 ? "record" : "records"}`}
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

function NewContacts(props: TeamProps) {
  const { client, actor, workspace, signedOut, recheck } = props;
  const { workspace_id, membership_id } = workspace;
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const settings = useCrmSettings(props);
  const id = useId();
  /** What they chose, until the instance has it. */
  const [chosen, setChosen] = useState<boolean>();
  const [failure, setFailure] = useState<Problem>();
  const creates = chosen ?? settings.data?.creates_companies;

  async function choose(next: boolean) {
    if (chosen !== undefined) return;
    setChosen(next);
    setFailure(undefined);
    const why = await ask(
      () =>
        client.POST("/api/workspaces/{workspace_id}/crm/settings/change", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          params: { path: { workspace_id } },
          body: { workspace: { actor, workspace_id, membership_id }, creates_companies: next },
        }),
      () => whileShown(signedOut),
    );
    if (why === "forbidden") whileShown(recheck);
    await cache.invalidateQueries({ queryKey: crmSettings });
    setChosen(undefined);
    setFailure(why);
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        New contacts
      </h2>
      <div className="surface-card flex min-h-[calc(var(--item-h)+4px)] flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-(--space-4) py-(--space-2-5)">
        <span id={`${id}-companies`} className="min-w-0 flex-1">
          Create the company of a new contact
        </span>
        {creates === undefined ? (
          settings.isError ? (
            <Button
              variant="outline"
              className="max-sm:h-11"
              disabled={settings.isFetching}
              focusableWhenDisabled
              onClick={() => void settings.refetch()}
            >
              Retry
            </Button>
          ) : (
            <span aria-hidden className="skeleton h-3 w-8 rounded-xs" />
          )
        ) : managesTeam(workspace.role) ? (
          <Switch
            aria-labelledby={`${id}-companies`}
            checked={creates}
            onCheckedChange={(next) => void choose(next)}
          />
        ) : (
          <span className="font-medium">{creates ? "On" : "Off"}</span>
        )}
      </div>
      {settings.isError && (
        <Alert>
          {creates === undefined
            ? "Could not load the settings."
            : "Could not check the settings. This may be out of date."}
        </Alert>
      )}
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
