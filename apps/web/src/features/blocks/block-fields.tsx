import { Input } from "@base-ui/react/input";
import type { ReactNode } from "react";

import { Choices, field, option } from "@/components/form-window";
import type { Details, Problem } from "@/sync/types";
import { BlockMark } from "./block-mark";
import { glyphs, paints, type Glyph, type Paint } from "./catalog";

/**
 * People type "crm.example". Anything that names a scheme goes to the server as
 * it is. A number after the colon is a port only when a host name comes before it.
 */
export function address(typed: string) {
  const value = typed.trim();
  const scheme = /^(?!(localhost|[^:]*\.[^:]*):\d)[a-z][a-z\d+.-]*:/i;
  return !value || scheme.test(value) ? value : "https://" + value;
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
  change,
  readOnly,
  invalid,
  conflicts,
}: {
  details: Details;
  change: <Field extends keyof Details>(field: Field, value: Details[Field]) => void;
  readOnly: boolean;
  invalid?: Problem | undefined;
  /** Shown under the field each belongs to. */
  conflicts?: Partial<Record<keyof Details, ReactNode>>;
}) {
  return (
    <>
      <div className="flex items-end gap-3">
        <BlockMark
          block={{ name: name.trim() || "A", paint, glyph }}
          className="size-11 rounded-panel text-base sm:size-10 [&_svg]:size-[1.125rem]"
        />
        <label className="flex min-w-0 flex-1 flex-col gap-(--space-1-5) font-medium">
          Name
          <Input
            name="name"
            autoComplete="off"
            placeholder="CRM"
            value={name}
            readOnly={readOnly}
            aria-invalid={invalid === "invalid_name"}
            aria-describedby={invalid === "invalid_name" ? "block-name-error" : undefined}
            className={field}
            onChange={(event) => change("name", event.target.value)}
          />
        </label>
      </div>
      {invalid === "invalid_name" && (
        <p id="block-name-error" role="alert" className="-mt-(--space-2) text-destructive">
          Use 1 to 100 characters.
        </p>
      )}
      {conflicts?.name}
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
            Use a web address that starts with http:// or https://, without a username or password.
          </span>
        ) : (
          "Everyone signs in there with their own account."
        )}
      </p>
      {conflicts?.destination}
      <Choices legend="Icon" readOnly={readOnly}>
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
                disabled={readOnly && glyph !== value}
                onChange={() => change("glyph", value)}
              />
              <Icon aria-hidden />
            </label>
          );
        })}
      </Choices>
      {conflicts?.glyph}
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
      {conflicts?.paint}
    </>
  );
}
