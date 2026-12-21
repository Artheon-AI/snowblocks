import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { privateRequest } from "@/components/account";
import { managesTeam } from "@/components/team-settings";
import { Button } from "@/components/ui/button";
import { BlockMark, glyphs, paints, type Glyph, type Paint, type WorkspaceBlocks } from "./blocks";

type Request = components["schemas"]["AddBlock"];
/** Why the last attempt did not finish. "unknown" may have been saved. */
type Problem = "name" | "destination" | "refused" | "unknown";

/** People type "crm.example". Anything that names a scheme goes to the server as it is. */
function address(typed: string) {
  const value = typed.trim();
  return !value || /^[a-z][a-z\d+.-]*:(?!\d)/i.test(value) ? value : "https://" + value;
}

const field =
  "surface-field h-11 min-w-0 rounded-lg px-2.5 text-[1rem] font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-8 sm:text-sm";
const option =
  "grid h-11 cursor-pointer place-items-center rounded-lg text-icon hover:bg-(--wash-on) has-checked:bg-(--wash-press) has-checked:text-foreground has-focus-visible:outline-2 has-disabled:cursor-default sm:h-8 [&_svg]:size-4";
const options =
  "grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-0.5 sm:grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]";

export function AddBlock({
  client,
  workspace,
  list,
  signedOut,
  recheck,
  close,
  added,
  pending,
  setPending,
}: {
  client: SnowblocksApiClient;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  signedOut: () => void;
  recheck: () => void;
  close: () => void;
  added: (id: string) => void;
  /** The window stays open while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const unused = (Object.keys(paints) as Paint[]).find(
    (paint) => !list.blocks?.some((block) => block.paint === paint),
  );
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [paint, setPaint] = useState<Paint>(unused ?? "blue");
  const [glyph, setGlyph] = useState<Glyph | null>(null);
  const [problem, setProblem] = useState<Problem>();
  // Kept while an outcome is unknown, so trying again repeats the same operation.
  const unanswered = useRef<Request>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const locked = pending || problem === "unknown";

  function stop(reason: Problem, input?: string) {
    setProblem(reason);
    const control = input && form.current?.elements.namedItem(input);
    if (control instanceof HTMLInputElement) control.focus();
    // It may have been saved. The list says so if it was.
    if (reason === "unknown") list.refresh();
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const { workspace_id } = workspace;
    const body = (unanswered.current ??= {
      workspace: list.context,
      operation_id: crypto.randomUUID(),
      name,
      destination: address(destination),
      paint,
      glyph,
    });
    setPending(true);
    setProblem(undefined);
    try {
      const { data, error, response } = await client.POST(
        "/api/workspaces/{workspace_id}/blocks/add",
        {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          params: { path: { workspace_id } },
          body,
        },
      );
      if (data) {
        await list.include(data);
        // The person may have moved to another workspace by now.
        if (form.current) added(data.block.block_id);
        return;
      }
      const reason = error?.error;
      if (response.status === 401) return signedOut();
      // A proxy can also answer 5xx for a request the instance went on to finish.
      if (response.status >= 500) return stop("unknown");
      unanswered.current = undefined;
      if (reason === "invalid_name") stop("name", "name");
      else if (reason === "invalid_destination") stop("destination", "destination");
      else if (response.status === 403) {
        stop("refused");
        recheck();
      } else stop("refused");
    } catch {
      stop("unknown");
    } finally {
      setPending(false);
    }
  }

  const allowed = managesTeam(workspace.role);
  return (
    <Dialog.Popup className="surface-pop fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl p-4 outline-none">
      <div className="flex flex-col gap-1">
        <Dialog.Title className="type-title text-base">Add a block</Dialog.Title>
        <Dialog.Description className="text-pretty text-text-2 wrap-anywhere">
          {allowed
            ? `Save an app your team already uses. Everyone in ${workspace.name} can see it and its address.`
            : `Only the Owner and Admins can add blocks to ${workspace.name}.`}
        </Dialog.Description>
      </div>
      {allowed ? (
        <form
          ref={form}
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => void submit(event)}
        >
          <div className="flex items-end gap-3">
            <BlockMark
              block={{ name: name.trim() || "A", paint, glyph }}
              className="size-11 rounded-panel text-base sm:size-10 [&_svg]:size-[1.125rem]"
            />
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 font-medium">
              Name
              <Input
                name="name"
                autoComplete="off"
                placeholder="CRM"
                value={name}
                readOnly={locked}
                aria-invalid={problem === "name"}
                aria-describedby={problem === "name" ? "block-name-error" : undefined}
                className={field}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          </div>
          {problem === "name" && (
            <p id="block-name-error" role="alert" className="-mt-2 text-destructive">
              Use 1–100 characters for the name.
            </p>
          )}
          <label className="flex flex-col gap-1.5 font-medium">
            Web address
            <Input
              name="destination"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              placeholder="https://crm.example.com"
              value={destination}
              readOnly={locked}
              aria-invalid={problem === "destination"}
              aria-describedby="block-address-hint"
              className={field}
              onChange={(event) => setDestination(event.target.value)}
            />
          </label>
          <p id="block-address-hint" className="-mt-2 text-pretty text-text-2">
            {problem === "destination" ? (
              <span role="alert" className="text-destructive">
                Use a web address that starts with http:// or https://, without a username or
                password.
              </span>
            ) : (
              "It opens outside Snowblocks. Each person needs their own access there."
            )}
          </p>
          <Choices legend="Icon" disabled={locked}>
            <label className={option} title="First letter">
              <input
                type="radio"
                name="glyph"
                className="sr-only"
                aria-label="First letter"
                checked={glyph === null}
                onChange={() => setGlyph(null)}
              />
              <span aria-hidden className="text-sm font-semibold uppercase">
                {Array.from(name.trim())[0] ?? "A"}
              </span>
            </label>
            {(Object.keys(glyphs) as Glyph[]).map((value) => {
              const { label, icon: Icon } = glyphs[value];
              return (
                <label key={value} className={option} title={label}>
                  <input
                    type="radio"
                    name="glyph"
                    className="sr-only"
                    aria-label={label}
                    checked={glyph === value}
                    onChange={() => setGlyph(value)}
                  />
                  <Icon aria-hidden />
                </label>
              );
            })}
          </Choices>
          <Choices legend="Colour" disabled={locked}>
            {(Object.keys(paints) as Paint[]).map((value) => (
              <label key={value} className={option} title={paints[value]}>
                <input
                  type="radio"
                  name="paint"
                  className="peer sr-only"
                  aria-label={paints[value]}
                  checked={paint === value}
                  onChange={() => setPaint(value)}
                />
                <span
                  aria-hidden
                  data-c={value}
                  className="tile size-5 rounded-md peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-foreground"
                />
              </label>
            ))}
          </Choices>
          {problem === "unknown" && (
            <p role="alert" className="text-pretty text-destructive wrap-anywhere">
              Could not confirm that {name.trim()} was added. Try again. It won’t be added twice.
            </p>
          )}
          {problem === "refused" && (
            <p role="alert" className="text-pretty text-destructive wrap-anywhere">
              {workspace.name} did not accept this block. Check your access and try again.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="max-sm:h-11 max-sm:flex-1"
              disabled={pending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="max-sm:h-11 max-sm:flex-1"
              disabled={pending}
              focusableWhenDisabled
            >
              {pending ? "Adding…" : problem === "unknown" ? "Try again" : "Add block"}
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="outline" className="self-end max-sm:h-11" onClick={close}>
          Close
        </Button>
      )}
    </Dialog.Popup>
  );
}

function Choices({
  legend,
  disabled,
  children,
}: {
  legend: string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0 disabled:opacity-45">
      <legend className="mb-1.5 font-medium">{legend}</legend>
      <div className={options}>{children}</div>
    </fieldset>
  );
}
