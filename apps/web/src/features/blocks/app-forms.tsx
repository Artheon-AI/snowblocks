import { Input } from "@base-ui/react/input";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { field } from "@/components/form-window";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Details } from "@/sync/types";
import type { Wanted } from "./adding";
import { addressFrom, isTaken, type App } from "./apps";
import { address, BlockFields, focusField, isAddress } from "./block-fields";
import { BlockMark } from "./block-mark";
import { ShelfPage } from "./shelf";

// The forms in the window that adds apps. They add nothing by themselves. What they hold is ticked
// in the list that they lead back to.

const next = (
  <Button type="submit" className="ml-auto max-sm:h-11 max-sm:w-full">
    Continue
  </Button>
);

/** An app that is not in the list, or another one of an app that is. */
export function AppForm({
  title,
  start,
  app,
  personal,
  taken = [],
  back,
  done,
}: {
  title: string;
  start: Details;
  /** The app it stands for, whose name is only a suggestion. */
  app?: App | undefined;
  personal: boolean;
  /** Names it may not have. */
  taken?: string[];
  back: () => void;
  /** With what the form had at the start, which `start` may no longer be. */
  done: (wanted: Wanted, first: Details) => void;
}) {
  const [first] = useState(start);
  const [details, setDetails] = useState(first);
  const [problem, setProblem] = useState<"invalid_name" | "invalid_destination" | "taken">();
  const fields = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const name = fields.current!.querySelector<HTMLInputElement>('[name="name"]')!;
    name.focus();
    name.select();
  }, []);
  return (
    <ShelfPage
      title={title}
      back={back}
      foot={next}
      submit={(form) => {
        const name = details.name.trim();
        const destination = address(details.destination);
        const { length } = Array.from(name);
        const wrong =
          !length || length > 100 || /\p{Cc}/u.test(name)
            ? "invalid_name"
            : isTaken(name, taken)
              ? "taken"
              : isAddress(destination)
                ? undefined
                : "invalid_destination";
        setProblem(wrong);
        if (wrong) focusField(form, wrong === "taken" ? "invalid_name" : wrong);
        else done({ ...details, name, destination, app: app?.id ?? null }, first);
      }}
    >
      <div ref={fields} className="flex flex-col gap-(--space-4)">
        <BlockFields
          wide
          details={details}
          app={app?.id ?? null}
          personal={personal}
          change={(field, value) => {
            setDetails((all) => ({ ...all, [field]: value }));
            setProblem(undefined);
          }}
          readOnly={false}
          invalid={problem === "taken" ? undefined : problem}
          taken={problem === "taken"}
        />
      </div>
    </ShelfPage>
  );
}

/** An app whose address differs for each customer. It asks for that part and shows the whole. */
export function AddressForm({
  app,
  known = "",
  back,
  done,
}: {
  app: App;
  /** What was filled in before. */
  known?: string | undefined;
  back: () => void;
  done: (address: string) => void;
}) {
  const id = useId();
  const { label, placeholder, after, hint, hosted } = app.ask!;
  const theirs = known.endsWith(after);
  const [cloud, setCloud] = useState(!known || theirs);
  const [part, setPart] = useState(theirs ? known.slice("https://".length, -after.length) : "");
  const [whole, setWhole] = useState(theirs ? "" : known);
  const [tried, setTried] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Whoever changes where it runs goes on with the arrow keys there.
  useLayoutEffect(() => input.current?.focus(), []);

  const typed = address(whole);
  const destination = cloud ? addressFrom(app.ask!, part) : isAddress(typed) ? typed : undefined;
  const wrong = tried && !destination;
  const example = cloud ? `https://${placeholder}${after}` : `https://${app.id}.example.com`;
  const problem = !cloud
    ? "Use a web address that starts with http:// or https://, without a username or password."
    : part.trim()
      ? "Use letters, numbers and hyphens."
      : `Fill in the first part of the address you use for ${app.name}.`;
  return (
    <ShelfPage
      title={`Add ${app.name}`}
      back={back}
      foot={next}
      submit={() => {
        setTried(true);
        if (destination) done(destination);
        else input.current?.focus();
      }}
    >
      <div className="flex flex-col gap-(--space-4)">
        {hosted && (
          <fieldset>
            <legend className="sr-only">Where {app.name} runs</legend>
            <Segmented
              name="where"
              options={[
                ["cloud", `${app.name} cloud`],
                ["own", "Our own server"],
              ]}
              now={cloud ? "cloud" : "own"}
              set={(where) => {
                setCloud(where === "cloud");
                setTried(false);
              }}
            />
          </fieldset>
        )}
        <div className="grid gap-(--space-4) sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-(--space-1-5)">
            <label htmlFor={id} className="font-medium">
              {cloud ? label : "Web address"}
            </label>
            <div
              className={cn(
                field,
                "flex items-center px-0 has-focus-visible:outline-2 has-aria-invalid:border-destructive",
              )}
            >
              <Input
                ref={input}
                id={id}
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={cloud ? placeholder : example}
                value={cloud ? part : whole}
                aria-invalid={wrong}
                aria-describedby={wrong || cloud ? id + "-help" : undefined}
                onChange={({ target: { value } }) => {
                  if (cloud) setPart(value);
                  else setWhole(value);
                  setTried(false);
                }}
                className="h-full min-w-0 flex-1 rounded-lg px-2.5 outline-none placeholder:text-text-3 max-sm:text-base"
              />
              {cloud && (
                <span aria-hidden className="pr-2 font-medium text-text-2">
                  {after}
                </span>
              )}
            </div>
            {(wrong || cloud) && (
              <p
                id={id + "-help"}
                role={wrong ? "alert" : undefined}
                className={cn("text-pretty", wrong ? "text-destructive" : "text-text-2")}
              >
                {wrong ? problem : hint}
              </p>
            )}
          </div>
          {/* What they get, before they press anything. */}
          <div className="flex min-w-0 flex-col gap-(--space-1-5)">
            <span className="font-medium">Opens</span>
            <div className="flex min-h-(--ctl) items-center gap-2.5">
              <BlockMark
                block={{ name: app.name, app: app.id, paint: "blue", glyph: "logo" }}
                className="size-11 rounded-lg [--plate-zoom:1] sm:size-(--ctl)"
              />
              <p
                aria-live="polite"
                className={cn(
                  "min-w-0 font-mono text-xs wrap-anywhere",
                  destination ? "text-foreground" : "text-text-3",
                )}
              >
                {destination ?? example}
              </p>
            </div>
          </div>
        </div>
      </div>
    </ShelfPage>
  );
}
