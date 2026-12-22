import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { useRef, type ComponentProps, type ReactNode } from "react";

import {
  BlockMark,
  glyphs,
  paints,
  useHeldFocus,
  type Block,
  type Glyph,
  type Paint,
  type Problem,
} from "./blocks";

/** What a person can choose for a block. */
export type Details = Pick<Block, "name" | "destination" | "paint" | "glyph">;

/**
 * People type "crm.example". Anything that names a scheme goes to the server as
 * it is. A number after the colon is a port only when a host name comes before it.
 */
export function address(typed: string) {
  const value = typed.trim();
  const scheme = /^(?!(localhost|[^:]*\.[^:]*):\d)[a-z][a-z\d+.-]*:/i;
  return !value || scheme.test(value) ? value : "https://" + value;
}

const field =
  "surface-field h-11 min-w-0 rounded-lg px-2.5 text-[1rem] font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-8 sm:text-sm";
const option =
  "grid h-11 cursor-pointer place-items-center rounded-lg text-icon hover:bg-(--wash-on) has-checked:bg-(--wash-press) has-checked:text-foreground has-focus-visible:outline-2 has-disabled:cursor-default sm:h-8 [&_svg]:size-4";
const options =
  "grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-0.5 sm:grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]";

/** Go to the field the instance refused, or to the choice in it. */
export function focusField(form: HTMLFormElement, field: string) {
  const name = field.replace("invalid_", "");
  form
    .querySelector<HTMLInputElement>(
      `[name="${name}"]:not([type="radio"]), [name="${name}"]:checked`,
    )
    ?.focus();
}

/** The window around a form. It keeps the keyboard when a control in it goes away. */
export function BlockWindow({
  title,
  description,
  children,
  ...props
}: { title: string; description: ReactNode } & ComponentProps<typeof Dialog.Popup>) {
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  return (
    <Dialog.Popup
      ref={popup}
      onFocus={onFocus}
      className="surface-pop fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl p-4 outline-none"
      {...props}
    >
      <div className="flex flex-col gap-1">
        <Dialog.Title className="type-title text-base">{title}</Dialog.Title>
        <Dialog.Description className="text-pretty text-text-2 wrap-anywhere">
          {description}
        </Dialog.Description>
      </div>
      {children}
    </Dialog.Popup>
  );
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
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 font-medium">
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
        <p id="block-name-error" role="alert" className="-mt-2 text-destructive">
          Use 1–100 characters for the name.
        </p>
      )}
      {conflicts?.name}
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
          readOnly={readOnly}
          aria-invalid={invalid === "invalid_destination"}
          aria-describedby="block-address-hint"
          className={field}
          onChange={(event) => change("destination", event.target.value)}
        />
      </label>
      <p id="block-address-hint" className="-mt-2 text-pretty text-text-2">
        {invalid === "invalid_destination" ? (
          <span role="alert" className="text-destructive">
            Use a web address that starts with http:// or https://, without a username or password.
          </span>
        ) : (
          "It opens outside Snowblocks. Each person needs their own access there."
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

export function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-pretty text-destructive wrap-anywhere">
      {children}
    </p>
  );
}

/** While nothing can change, the chosen option stays enabled so it can keep the keyboard. */
function Choices({
  legend,
  readOnly,
  children,
}: {
  legend: string;
  readOnly: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset aria-disabled={readOnly} className="min-w-0 aria-disabled:opacity-45">
      <legend className="mb-1.5 font-medium">{legend}</legend>
      <div className={options}>{children}</div>
    </fieldset>
  );
}
