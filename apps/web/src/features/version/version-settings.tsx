import { ArrowUpRight, LoaderCircle } from "lucide-react";
import { useId, useRef, useState } from "react";

import { CopyButton } from "@/components/copy";
import { heldUp } from "@/components/field";
import { OutsideLink } from "@/components/outside";
import { Button, buttonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { Problem } from "@/lib/api";
import { useHeldFocus } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useVersion, type Version, type VersionProps } from "./queries";
import { UpdateQuestion } from "./update-question";

const commands = ["docker compose pull", "docker compose up --detach --wait"];

/** Which version runs, and the way to the next one. Only for an administrator. */
export function VersionSettings(props: VersionProps) {
  const { client, actor } = props;
  const { version, options, change } = useVersion(props);
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  /** What they chose, until the instance has it. */
  const [daily, setDaily] = useState<boolean>();
  const [failure, setFailure] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const onFocus = useHeldFocus(heading);
  if (!version) return null;
  const { running, newest, updated_by, updating } = version;
  const offered = !!newest && !updating;
  const failed = !updating && !!version.last?.problem;

  async function check() {
    if (checking) return;
    setChecking(true);
    setChecked(false);
    setFailure("");
    const why = await change(() =>
      client.POST("/api/version/check", { ...options(), body: { actor } }),
    );
    setChecking(false);
    setChecked(!why);
    if (why) setFailure(notChecked(why));
  }
  async function choose(next: boolean) {
    if (daily !== undefined) return;
    setDaily(next);
    setFailure("");
    const body = { actor, daily: next };
    const why = await change(() => client.POST("/api/version/daily", { ...options(), body }));
    setDaily(undefined);
    if (why) setFailure(heldUp[why] ?? "Could not confirm that this is saved. Try again.");
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)" onFocus={onFocus}>
      <h2 ref={heading} id={id} tabIndex={-1} className="type-title w-fit text-lg outline-none">
        Version
      </h2>
      <ul className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
        <li className="flex min-h-(--item-h) flex-wrap items-center justify-between gap-x-3 gap-y-2 py-(--space-2-5)">
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-medium wrap-anywhere">Snowblocks {running}</p>
            <p role="status" className="text-xs text-pretty wrap-anywhere text-text-2">
              {describe(version, checked)}
            </p>
          </div>
          <div className={cn("flex shrink-0 items-center gap-2", offered && "max-sm:w-full")}>
            {updating && (
              <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-icon" />
            )}
            {offered && (
              <OutsideLink
                href={newest.page}
                className={cn(buttonVariants({ variant: "ghost" }), "max-sm:h-11 max-sm:flex-1")}
              >
                What’s new
                <ArrowUpRight aria-hidden data-icon="inline-end" />
              </OutsideLink>
            )}
            {offered && updated_by === "service" && (
              <Button className="max-sm:h-11 max-sm:flex-1" onClick={() => setAsking(true)}>
                {failed ? "Try again" : "Update"}
              </Button>
            )}
            {!newest && !updating && updated_by !== "nobody" && (
              <Button
                variant="outline"
                className="max-sm:h-11"
                disabled={checking}
                focusableWhenDisabled
                onClick={() => void check()}
              >
                {checking ? "Checking…" : "Check now"}
              </Button>
            )}
          </div>
        </li>
        {version.files && (
          <li className="flex min-h-(--item-h) flex-col justify-center py-(--space-2-5)">
            <p className="font-medium">Files can’t be added</p>
            <p role="alert" className="text-xs text-pretty wrap-anywhere text-text-2">
              {version.files.advice}
            </p>
          </li>
        )}
        {updated_by !== "nobody" && (
          <li className="flex min-h-(--item-h) items-center justify-between gap-3 py-(--space-2-5)">
            <span id={`${id}-daily`} className="min-w-0 font-medium">
              Check once a day
            </span>
            <Switch
              aria-labelledby={`${id}-daily`}
              checked={daily ?? version.daily}
              onCheckedChange={(next) => void choose(next)}
            />
          </li>
        )}
      </ul>
      {offered && updated_by === "compose" && (
        <div className="surface-card flex flex-col gap-(--space-2) rounded-xl p-(--space-4)">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">Run where your compose file is</h3>
            <CopyButton text={commands.join("\n")} what="the commands" />
          </div>
          <pre className="overflow-x-auto font-mono text-xs leading-relaxed">
            {commands.join("\n")}
          </pre>
        </div>
      )}
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      {newest && (
        <UpdateQuestion
          open={asking}
          close={() => setAsking(false)}
          version={newest.version}
          update={() => {
            setChecked(false);
            return change(() =>
              client.POST("/api/version/update", { ...options(), body: { actor } }),
            );
          }}
        />
      )}
    </section>
  );
}

/** How it is, in a sentence or two under the version that runs. */
function describe({ running, newest, last, updating, updated_by }: Version, checked: boolean) {
  if (updating)
    return `Updating${newest ? ` to ${newest.version}` : ""}. Snowblocks is away for about a minute.`;
  if (last?.problem) {
    const to = last.to ? ` to ${last.to}` : "";
    const now =
      last.ended === "returned"
        ? `so ${running} runs again. Nothing was lost.`
        : `so ${running} still runs.`;
    return `The update${to} didn’t work, ${now} ${last.problem.message} ${last.problem.next}`;
  }
  if (newest) return `${newest.version} is available`;
  if (updated_by === "nobody") return undefined;
  // It may have looked never, or long ago.
  return checked ? "Up to date, checked just now" : "No newer version is known";
}

const notChecked = (why: Problem) =>
  why === "no_releases"
    ? "Snowblocks could not reach GitHub, where new versions are. Check the internet connection of its machine, then try again."
    : why === "release_refused"
      ? "What is there now isn’t signed by us, so nothing was used. Try again later."
      : (heldUp[why] ?? "Could not check for a new version. Try again.");
