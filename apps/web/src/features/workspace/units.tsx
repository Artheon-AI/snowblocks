import currencies from "@catalog/currencies.json";
import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Alert } from "@/components/form-window";
import { Combobox } from "@/components/ui/combobox";
import { ask, privateRequest, type Problem } from "@/lib/api";
import { managesTeam } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import { accessChanged } from "./queries";

type Workspace = components["schemas"]["Workspace"];
type Setting = "time_zone" | "currency";
/** Saves what they chose, or what was there before. */
export type Save = (isBack?: boolean) => Promise<Problem | undefined>;

const names = new Intl.DisplayNames("en", { type: "currency" });
export const currencyName = (code: string) => names.of(code) ?? code;
const label = {
  time_zone: (name: string) => name.replaceAll("_", " "),
  currency: (code: string) => `${currencyName(code)} (${code})`,
};
const byLabel = (setting: Setting, values: string[]) =>
  values
    .map((value) => ({ value, label: label[setting](value) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, "en"));
/** Some browsers leave out UTC, which every workspace can have. */
export const choices = {
  time_zone: byLabel("time_zone", [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])]),
  currency: byLabel("currency", currencies),
};
const texts = {
  time_zone: { name: "Time zone", search: "Search time zones" },
  currency: { name: "Workspace currency", search: "Search currencies" },
};

/** The time zone or the currency of a workspace, as a row of its settings. */
export function Unit({
  setting,
  client,
  actor,
  signedOut,
  workspace,
  around = (_to, save) => save(),
  isDisabled = false,
}: {
  setting: Setting;
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  signedOut: () => void;
  workspace: Workspace;
  /** Where saving it takes more than that. */
  around?: (to: string, save: Save) => ReturnType<Save>;
  /** Whoever cannot change it sees it as something that others can change. */
  isDisabled?: boolean;
}) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const id = useId();
  /** What they chose, until the instance has it. */
  const [chosen, setChosen] = useState<string>();
  const [failure, setFailure] = useState<Problem>();
  const { workspace_id, membership_id, time_zone, currency } = workspace;

  async function choose(value: string) {
    if (chosen !== undefined) return;
    setChosen(value);
    setFailure(undefined);
    const [now, next] = [workspace[setting], value];
    const why = await around(value, async (isBack = false) => {
      const [from, to] = isBack ? [next, now] : [now, next];
      const units = { time_zone, currency };
      const refused = await ask(
        () =>
          client.POST("/api/workspaces/{workspace_id}/settings", {
            ...privateRequest,
            signal: AbortSignal.timeout(15000),
            params: { path: { workspace_id } },
            body: {
              workspace: { actor, workspace_id, membership_id },
              from: { ...units, [setting]: from },
              to: { ...units, [setting]: to },
            },
          }),
        () => whileShown(signedOut),
      );
      // What the instance has now is shown, whatever was asked for.
      await accessChanged(cache);
      return refused;
    });
    setChosen(undefined);
    setFailure(why);
  }
  const labelled = `${id}-label`;
  return (
    <div className="flex min-h-[calc(var(--item-h)+4px)] flex-wrap items-center justify-between gap-x-4 gap-y-2 py-(--space-2-5)">
      <dt id={labelled}>{texts[setting].name}</dt>
      <dd className="min-w-0">
        {isDisabled || managesTeam(workspace.role) ? (
          <Combobox
            aria-labelledby={labelled}
            aria-busy={chosen !== undefined}
            className="max-w-full"
            items={choices[setting]}
            value={chosen ?? workspace[setting]}
            choose={(next) => void choose(next)}
            search={texts[setting].search}
            readOnly={chosen !== undefined}
            disabled={isDisabled}
          />
        ) : (
          <span className="font-medium wrap-anywhere">{label[setting](workspace[setting])}</span>
        )}
      </dd>
      {failure && (
        <div className="w-full">
          <Alert>{refusals[failure] ?? "Could not confirm that this is saved. Try again."}</Alert>
        </div>
      )}
    </div>
  );
}

const refusals: Partial<Record<Problem, string>> = {
  forbidden: "Only the Owner and Admins can change this.",
  settings_changed: "Someone else changed this meanwhile. Check it and try again.",
  invalid_time_zone: "Snowblocks doesn’t know this time zone. Choose another one.",
};
