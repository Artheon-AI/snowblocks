import { Input } from "@base-ui/react/input";
import type { ReactNode } from "react";

import { Choices, field, option } from "@/components/form-window";
import { cn } from "@/lib/utils";
import type { Block, Details, Problem } from "@/sync/types";
import { appOf } from "./apps";
import { BlockMark, Logo } from "./block-mark";
import { glyphs, paints, type Paint, type Symbol } from "./catalog";

/**
 * People type "crm.example". Anything that names a scheme goes to the server as
 * it is. A number after the colon is a port only when a host name comes before it.
 */
export function address(typed: string) {
  const value = typed.trim();
  const scheme = /^(?!(localhost|[^:]*\.[^:]*):\d)[a-z][a-z\d+.-]*:/i;
  return !value || scheme.test(value) ? value : "https://" + value;
}

/** Whether the instance would take it as it is. The same rule as in `external.rs`. */
export function isAddress(value: string) {
  const url = URL.parse(value);
  return (
    !!url &&
    /^https?:$/.test(url.protocol) &&
    // Chrome reads a space there as %20.
    /^[^%\s]+$/.test(url.hostname) &&
    !url.username &&
    !url.password &&
    url.href.length <= 2048
  );
}

/** Go to the field the instance refused, or to the choice in it. */
export function focusField(form: HTMLFormElement, field: string) {
  const name = field.replace("invalid_", "");
  form
    .querySelector<HTMLInputElement>(
      `[name="${name}"]:not([type="radio"]), [name="${name}"]:checked`,
    )
    ?.focus();
}

export function BlockFields({
  details: { name, destination, paint, glyph = null },
  app: id = null,
  change,
  readOnly,
  invalid,
  conflicts,
  personal = false,
  wide = false,
  taken = false,
}: {
  details: Details;
  /** The app the block stands for, whose logo is the first picture to choose. */
  app?: Block["app"];
  change: <Field extends keyof Details>(field: Field, value: Details[Field]) => void;
  readOnly: boolean;
  invalid?: Problem | undefined;
  personal?: boolean;
  /** Name and address stand side by side where there is room. */
  wide?: boolean;
  /** They have another block with this name. */
  taken?: boolean;
  /** Shown under the field each belongs to. */
  conflicts?: Partial<Record<keyof Details, ReactNode>>;
}) {
  const app = appOf(id);
  return (
    <>
      <div className={cn("grid gap-(--space-4)", wide && "sm:grid-cols-2")}>
        <div className="flex min-w-0 flex-col gap-(--space-4)">
          <div className="flex items-end gap-3">
            <BlockMark
              block={{ name: name.trim() || "A", app: id, paint, glyph }}
              className={cn(
                "size-11 rounded-panel text-base sm:size-10 [--plate-zoom:1] [&_svg]:size-[1.125rem]",
                wide && "sm:size-(--ctl) sm:rounded-lg",
              )}
            />
            <label className="flex min-w-0 flex-1 flex-col gap-(--space-1-5) font-medium">
              Name
              <Input
                name="name"
                autoComplete="off"
                placeholder="Team wiki"
                value={name}
                readOnly={readOnly}
                aria-invalid={invalid === "invalid_name" || taken}
                aria-describedby={
                  invalid === "invalid_name" || taken ? "block-name-error" : undefined
                }
                className={field}
                onChange={(event) => change("name", event.target.value)}
              />
            </label>
          </div>
          {(invalid === "invalid_name" || taken) && (
            <p id="block-name-error" role="alert" className="-mt-(--space-2) text-destructive">
              {taken
                ? `You already have “${name.trim()}”. Use another name.`
                : "Use 1 to 100 characters."}
            </p>
          )}
          {conflicts?.name}
        </div>
        <div className="flex min-w-0 flex-col gap-(--space-4)">
          <label className="flex flex-col gap-(--space-1-5) font-medium">
            Web address
            <Input
              name="destination"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              placeholder="https://crm.example.com"
              value={destination}
              readOnly={readOnly}
              aria-invalid={invalid === "invalid_destination"}
              aria-describedby="block-address-hint"
              className={field}
              onChange={(event) => change("destination", event.target.value)}
            />
          </label>
          <p id="block-address-hint" className="-mt-(--space-2) text-pretty text-text-2">
            {invalid === "invalid_destination" ? (
              <span role="alert" className="text-destructive">
                Use a web address that starts with http:// or https://, without a username or
                password.
              </span>
            ) : personal ? (
              "You sign in there as usual."
            ) : (
              "Everyone signs in there with their own account."
            )}
          </p>
          {conflicts?.destination}
        </div>
      </div>
      <Choices legend="Icon" readOnly={readOnly}>
        {app && (
          <label className={option} title={`${app.name} logo`}>
            <input
              type="radio"
              name="glyph"
              className="sr-only"
              aria-label={`${app.name} logo`}
              checked={glyph === "logo"}
              disabled={readOnly && glyph !== "logo"}
              onChange={() => change("glyph", "logo")}
            />
            <span
              aria-hidden
              className="plate grid size-5 place-items-center rounded-md [--plate-zoom:1.24]"
            >
              <Logo app={app} />
            </span>
          </label>
        )}
        <label className={option} title="First letter">
          <input
            type="radio"
            name="glyph"
            className="sr-only"
            aria-label="First letter"
            checked={glyph === null}
            disabled={readOnly && glyph !== null}
            onChange={() => change("glyph", null)}
          />
          <span aria-hidden className="text-sm font-semibold uppercase">
            {Array.from(name.trim())[0] ?? "A"}
          </span>
        </label>
        {(Object.keys(glyphs) as Symbol[]).map((value) => {
          const { label, icon: Icon } = glyphs[value];
          return (
            <label key={value} className={option} title={label}>
              <input
                type="radio"
                name="glyph"
                className="sr-only"
                aria-label={label}
                checked={glyph === value}
                disabled={readOnly && glyph !== value}
                onChange={() => change("glyph", value)}
              />
              <Icon aria-hidden />
            </label>
          );
        })}
      </Choices>
      {conflicts?.glyph}
      {/* A logo has colours of its own. */}
      {(glyph !== "logo" || conflicts?.paint) && (
        <Choices legend="Colour" readOnly={readOnly}>
          {(Object.keys(paints) as Paint[]).map((value) => (
            <label key={value} className={option} title={paints[value]}>
              <input
                type="radio"
                name="paint"
                className="peer sr-only"
                aria-label={paints[value]}
                checked={paint === value}
                disabled={readOnly && paint !== value}
                onChange={() => change("paint", value)}
              />
              <span
                aria-hidden
                data-c={value}
                className="tile size-5 rounded-md peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-foreground"
              />
            </label>
          ))}
        </Choices>
      )}
      {conflicts?.paint}
    </>
  );
}
