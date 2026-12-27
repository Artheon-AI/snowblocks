// PROTOTYPE ONLY. A row of names with a colour and an order: the options of a field, and the stages
// of a list. Drag a line by its grip, or move it with the arrow keys. Enter goes on to the next.
import { GripVertical, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { Dot } from "./marks";
import { newId, TONES, type Stage, type Tone } from "./model";

const TONE_NAME: Record<Tone, string> = {
  slate: "Grey",
  blue: "Blue",
  violet: "Violet",
  amber: "Amber",
  teal: "Teal",
  green: "Green",
  red: "Red",
};

export function PickTone({
  value = "slate",
  label,
  onPick,
}: {
  value?: Tone | undefined;
  label: string;
  onPick: (tone: Tone) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Colour of ${label}: ${TONE_NAME[value]}`}
            title="Colour"
            className="grid size-(--ctl-xs) shrink-0 place-items-center rounded-md outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)"
          />
        }
      >
        <Dot tone={value} className="size-2" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto flex-row gap-0.5 p-1">
        {TONES.map((tone) => (
          <button
            key={tone}
            type="button"
            aria-label={TONE_NAME[tone]}
            title={TONE_NAME[tone]}
            aria-pressed={tone === value}
            onClick={() => {
              onPick(tone);
              setOpen(false);
            }}
            className="grid size-7 place-items-center rounded-md outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-(--wash-press)"
          >
            <Dot tone={tone} className="size-2.5" />
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Lines that change places by a grip, with the pointer or the arrow keys. */
export function useReorder(ids: string[], place: (id: string, to: number) => void) {
  const list = useRef<HTMLUListElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  const move = (id: string, to: number) => {
    const at = Math.max(0, Math.min(ids.length - 1, to));
    if (ids[at] !== id) place(id, at);
  };
  const grip = (id: string, name: string) => (
    <button
      type="button"
      aria-label={`Move ${name} with the arrow keys`}
      title="Drag to move"
      onKeyDown={(event) => {
        const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!by) return;
        event.preventDefault();
        event.stopPropagation();
        move(id, ids.indexOf(id) + by);
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setHeld(id);
      }}
      onPointerMove={(event) => {
        if (held !== id) return;
        const to = Array.from(list.current?.children ?? []).findIndex((line) => {
          const box = line.getBoundingClientRect();
          return event.clientY >= box.top && event.clientY <= box.bottom;
        });
        if (to !== -1) move(id, to);
      }}
      onPointerUp={() => setHeld(null)}
      onPointerCancel={() => setHeld(null)}
      className="grid h-(--ctl-sm) w-5 shrink-0 cursor-grab touch-none place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <GripVertical className="size-3.5" />
    </button>
  );
  return { list, held, grip };
}

export function OptionsEditor<T extends Stage>({
  options,
  onChange,
  legend,
  add,
  used = () => 0,
  keepUsed = false,
  least = 0,
}: {
  options: T[];
  onChange: (options: T[]) => void;
  legend: string;
  /** The words on the button, such as "Add a stage". */
  add: string;
  /** How many records have it. */
  used?: (id: string) => number;
  /** One that is in use cannot be taken away here. */
  keepUsed?: boolean;
  least?: number;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const { list, held, grip } = useReorder(
    options.map((one) => one.id),
    (id, to) => {
      const from = options.findIndex((one) => one.id === id);
      const one = options[from];
      if (one) onChange(options.toSpliced(from, 1).toSpliced(to, 0, one));
    },
  );
  useEffect(() => {
    if (!focus) return;
    list.current?.querySelector<HTMLInputElement>(`[data-option="${CSS.escape(focus)}"]`)?.focus();
  }, [focus, list]);
  const more = (after = options.length, names = [""]) => {
    const fresh = names.map(
      (name, index) =>
        ({
          id: newId("o"),
          name,
          tone: TONES[(options.length + index) % TONES.length] ?? "slate",
        }) as T,
    );
    onChange(options.toSpliced(after, 0, ...fresh));
    setFocus(fresh.at(-1)?.id ?? null);
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-(--space-1-5) font-medium">{legend}</legend>
      <ul ref={list} className="flex flex-col gap-1">
        {options.map((option, index) => {
          const many = used(option.id);
          const locked = options.length <= least || (keepUsed && many > 0);
          return (
            <li
              key={option.id}
              className={cn(
                "flex items-center gap-1 rounded-lg",
                held === option.id && "bg-(--wash-on)",
              )}
            >
              {grip(option.id, option.name || "this one")}
              <PickTone
                value={option.tone}
                label={option.name || "this one"}
                onPick={(tone) =>
                  onChange(options.map((one) => (one.id === option.id ? { ...one, tone } : one)))
                }
              />
              <Input
                data-option={option.id}
                aria-label={`${legend} ${String(index + 1)}`}
                value={option.name}
                placeholder="Name"
                onChange={(event) =>
                  onChange(
                    options.map((one) =>
                      one.id === option.id ? { ...one, name: event.target.value } : one,
                    ),
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.metaKey && option.name.trim()) {
                    event.preventDefault();
                    more(index + 1);
                  }
                  if (event.key === "Backspace" && option.name === "" && !locked) {
                    event.preventDefault();
                    setFocus(options[index - 1]?.id ?? null);
                    onChange(options.filter((one) => one.id !== option.id));
                  }
                }}
                onPaste={(event) => {
                  // A column copied from a spreadsheet becomes one line for each cell.
                  const names = event.clipboardData
                    .getData("text")
                    .split(/[\n\t]+/)
                    .map((name) => name.trim())
                    .filter(Boolean);
                  if (names.length < 2) return;
                  event.preventDefault();
                  more(index + 1, names);
                }}
              />
              {options.some((one) => used(one.id) > 0) && (
                <span className="min-w-7 shrink-0 text-right text-xs text-text-3 tabular-nums">
                  {many > 0 && many}
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${option.name || "this one"}`}
                title={
                  locked && many > 0 ? `${String(many)} still have it. Move them first.` : "Remove"
                }
                disabled={locked}
                onClick={() => onChange(options.filter((one) => one.id !== option.id))}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start font-normal text-text-2"
        onClick={() => more()}
      >
        <Plus data-icon="inline-start" />
        {add}
      </Button>
    </fieldset>
  );
}
