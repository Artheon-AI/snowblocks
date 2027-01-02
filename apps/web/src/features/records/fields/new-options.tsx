import { Plus, X } from "lucide-react";
import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

import { field } from "@/components/form-window";
import { Grip, useReorder } from "@/components/reorder";
import { Button } from "@/components/ui/button";
import { colours, PickColour } from "@/features/records/option-colour";
import { cn } from "@/lib/utils";

/** An option that nobody saved yet. */
export type NewOption = { id: string; name: string; colour: string };
/** One more, in the colour that comes next. */
const fresh = (at: number, name = ""): NewOption => ({
  ...{ id: crypto.randomUUID(), name },
  colour: colours[at % colours.length]!,
});
export const firstOptions = () => [fresh(0), fresh(1)];

/** The options that a new choice begins with: their order, their colours and their names. */
export function NewOptions({
  options,
  change,
  disabled,
  error,
}: {
  options: NewOption[];
  change: (options: NewOption[]) => void;
  disabled: boolean;
  /** Why they were not saved. */
  error?: string | undefined;
}) {
  const focus = useRef<string>(undefined);
  const more = useRef<HTMLButtonElement>(null);
  const { list, held, gripOf } = useReorder(
    options.map(({ id }) => id),
    (id, to) => {
      const from = options.findIndex((one) => one.id === id);
      change(options.toSpliced(from, 1).toSpliced(to, 0, options[from]!));
    },
  );
  useEffect(() => {
    const { current: id } = focus;
    if (id === undefined) return;
    focus.current = undefined;
    const line = list.current?.querySelector<HTMLInputElement>(`[data-line="${CSS.escape(id)}"]`);
    (line ?? more.current)?.focus();
  }, [options, list]);
  const set = (id: string, says: Partial<NewOption>) =>
    change(options.map((one) => (one.id === id ? { ...one, ...says } : one)));
  const add = (at = options.length, names = [""]) => {
    const all = names.map((name, place) => fresh(options.length + place, name));
    focus.current = all.at(-1)!.id;
    change(options.toSpliced(at, 0, ...all));
  };
  const remove = (at: number) => {
    // The keyboard goes on with the line before it, or the next one.
    focus.current = (options[at - 1] ?? options[at + 1])?.id ?? "";
    change(options.toSpliced(at, 1));
  };
  function keydown(event: KeyboardEvent, at: number) {
    const { name } = options[at]!;
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      const next = options[at + 1];
      if (!name.trim()) return;
      if (!next || next.name) return add(at + 1);
      // The next one is still empty, so it is the one to go on with.
      list.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(next.id)}"]`)?.focus();
    } else if (event.key === "Backspace" && !name) {
      event.preventDefault();
      remove(at);
    }
  }
  function paste(event: ClipboardEvent, at: number) {
    // A column of a spreadsheet becomes a line for each cell.
    const text = event.clipboardData.getData("text").split(/[\r\n\t]+/);
    const names = text.flatMap((name) => name.trim().slice(0, 60) || []);
    if (names.length < 2) return;
    event.preventDefault();
    if (options[at]!.name) return add(at + 1, names);
    const all = names.map((name, place) => fresh(options.length + place - 1, name));
    focus.current = all.at(-1)!.id;
    change(options.toSpliced(at, 1, { ...options[at]!, name: names[0]! }, ...all.slice(1)));
  }
  return (
    <fieldset className="flex min-w-0 flex-col gap-1" disabled={disabled}>
      <legend className="mb-(--space-1-5) font-medium">Options</legend>
      <ul ref={list} className="flex flex-col gap-1">
        {options.map(({ id, name, colour }, at) => {
          const called = name.trim() || `option ${String(at + 1)}`;
          return (
            <li
              key={id}
              className={cn("flex items-center gap-1 rounded-lg", held === id && "bg-(--wash-on)")}
            >
              <Grip name={called} of={gripOf(id)} />
              <PickColour
                value={colour}
                label={called}
                pick={(next) => set(id, { colour: next })}
              />
              <input
                data-line={id}
                aria-label={`Option ${String(at + 1)}`}
                placeholder="Name"
                maxLength={60}
                value={name}
                onChange={({ target }) => set(id, { name: target.value })}
                onKeyDown={(event) => keydown(event, at)}
                onPaste={(event) => paste(event, at)}
                className={cn(field, "w-0 flex-1")}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${called}`}
                title="Remove"
                onClick={() => remove(at)}
              >
                <X aria-hidden />
              </Button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-pretty wrap-anywhere text-destructive">
          {error}
        </p>
      )}
      <Button
        ref={more}
        type="button"
        variant="ghost"
        size="sm"
        className="self-start font-normal text-text-2 max-sm:h-11"
        onClick={() => add()}
      >
        <Plus aria-hidden /> Add an option
      </Button>
    </fieldset>
  );
}
