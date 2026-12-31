import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { PanelRight, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

import { Keys } from "@/components/keys";
import { Button } from "@/components/ui/button";
import { Close, Window } from "@/components/window";
import { useResults, type Sources } from "./results";

export function SearchWindow({
  finalFocus,
  ...sources
}: Sources & {
  finalFocus: () => HTMLElement | false | null;
}) {
  const { list, switcher } = sources;
  const [preview, setPreview] = useState(true);
  const [query, setQuery] = useState("");
  /** The highlighted result: the first one at hand until the person moves. */
  const [chosen, choose] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const { current } = switcher;
  const { failed, checking } = list;
  /** Another window opens in place of this one, and the keyboard belongs there. */
  const goesOn = useRef(false);
  const { groups, results, isNothing } = useResults(query, {
    ...sources,
    hide() {
      goesOn.current = true;
      sources.hide();
    },
  });
  // When the highlighted result goes away, Enter must not open another one in its place.
  if (chosen === undefined && results[0]) choose(results[0].id);
  const selected = results.find((result) => result.id === chosen);
  useLayoutEffect(() => {
    options.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [chosen, query]);
  /** The arrows work from anywhere in the window. Enter on a button is for that button. */
  function keydown(event: KeyboardEvent) {
    // Safari ends a composition before the key that ended it, and marks only that key.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      if (event.target instanceof Element && event.target.closest("button")) return;
      event.preventDefault();
      selected?.run(event.metaKey || event.ctrlKey);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const from = selected ? results.indexOf(selected) : down ? -1 : 0;
      choose(results.at((from + (down ? 1 : -1)) % results.length)?.id);
    }
  }
  /** A click elsewhere in the window takes the keyboard from the input, so give it back. */
  function clicked({ detail, nativeEvent }: MouseEvent) {
    // Enter on a button counts no click. On a phone the keyboard would come up again.
    if (!detail || (nativeEvent instanceof PointerEvent && nativeEvent.pointerType === "touch"))
      return;
    // Someone may have marked the address in the preview to copy it.
    if (getSelection()?.isCollapsed !== false) input.current?.focus();
  }
  return (
    <Window
      onKeyDown={keydown}
      onClick={clicked}
      initialFocus={input}
      finalFocus={() => (goesOn.current ? false : finalFocus())}
      // On a phone it is as high as its list and stays at the top, clear of the keyboard.
      className="[--window-h:29.375rem] max-sm:mt-0 max-sm:h-fit max-sm:max-h-dvh sm:w-[calc(100vw-3rem)] sm:max-w-4xl"
    >
      <Dialog.Title className="sr-only">Search</Dialog.Title>
      <div className="flex h-(--find-h) shrink-0 items-center gap-3 border-b border-hair pr-(--space-2) pl-(--space-4)">
        <Search aria-hidden className="size-4 shrink-0 text-icon" />
        <Input
          role="combobox"
          aria-label="Search"
          aria-controls="places"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={selected && "result-" + selected.id}
          autoComplete="off"
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            choose(undefined);
          }}
          placeholder={"Search " + current.name}
          className="h-full min-w-0 flex-1 text-base outline-none"
        />
        <button
          type="button"
          className="hidden size-(--ctl-sm) place-items-center rounded-lg text-icon hover:bg-(--wash-on) sm:grid"
          aria-label="Show preview"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          <PanelRight className="size-4" />
        </button>
        <div className="sm:hidden">
          <Close label="Close search" />
        </div>
      </div>
      <div className="flex min-h-0 max-sm:h-[min(56dvh,24rem)] sm:flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto p-(--space-2)">
          {isNothing && !failed && (
            <p role="status" className="p-(--space-2) text-text-2">
              No matches
            </p>
          )}
          <div role="listbox" aria-label="Places and commands" id="places" ref={options}>
            {groups.map(
              ({ label, items: group }, i) =>
                group.length > 0 && (
                  <div key={i} role="group" aria-label={label}>
                    {label && (
                      <p
                        aria-hidden
                        className="px-(--space-2) pt-(--space-2) pb-1 text-xs font-medium text-text-3"
                      >
                        {label}
                      </p>
                    )}
                    {group.map(({ id, title, note, kind, key, icon, run }) => (
                      <button
                        type="button"
                        tabIndex={-1}
                        role="option"
                        aria-selected={id === selected?.id}
                        key={id}
                        id={"result-" + id}
                        onPointerMove={(event) => {
                          if (event.pointerType === "mouse") choose(id);
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => run(event.metaKey || event.ctrlKey)}
                        className="flex h-11 w-full items-center gap-2.5 rounded-lg px-(--space-2) text-left aria-selected:bg-(--wash-on) sm:h-(--result-h) [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
                      >
                        {icon}
                        <span className="min-w-0 truncate">{title}</span>
                        {note && (
                          <span className="max-w-1/2 shrink-0 truncate text-text-2">{note}</span>
                        )}
                        <span className="ml-auto shrink-0 pl-2 text-xs text-text-2 max-sm:hidden">
                          {key ? <Keys keys={[key]} /> : kind}
                        </span>
                      </button>
                    ))}
                  </div>
                ),
            )}
          </div>
          {failed ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 p-(--space-2) text-text-2"
            >
              <p>
                {list.blocks
                  ? "Could not check this workspace’s blocks. Some may be missing or out of date."
                  : "Could not load this workspace’s blocks."}
              </p>
              <Button
                variant="outline"
                className="max-sm:h-11"
                disabled={checking}
                focusableWhenDisabled
                onClick={() => {
                  // The button goes away once this works, so hand on its focus first.
                  input.current?.focus();
                  list.refresh();
                }}
              >
                Retry
              </Button>
            </div>
          ) : (
            !list.blocks && (
              <p role="status" className="p-(--space-2) text-text-2">
                Loading blocks…
              </p>
            )
          )}
        </div>
        {preview && selected && (
          <aside
            aria-label="Preview"
            className="hidden w-80 max-w-[42%] flex-col gap-(--space-3) overflow-y-auto border-l border-hair bg-(--wash) p-(--space-4) sm:flex [&>span]:size-8 [&>span]:rounded-lg [&>span]:text-base [&>span>svg]:size-4 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
          >
            {selected.icon}
            <h2 className="type-title text-base wrap-anywhere">{selected.title}</h2>
            <div className="flex flex-col gap-(--space-3) text-text-2">{selected.description}</div>
          </aside>
        )}
      </div>
      <div className="hidden h-(--strip-h) shrink-0 items-center gap-4 border-t border-hair px-(--space-3) text-xs text-text-2 sm:flex">
        <span className="flex items-center gap-1.5">
          <Keys keys={["↑", "↓"]} /> Select
        </span>
        <span className="flex items-center gap-1.5">
          <Keys keys={["↵"]} /> Open
        </span>
        {selected?.place && (
          <span className="flex items-center gap-1.5">
            <Keys keys={["mod", "↵"]} /> New tab
          </span>
        )}
      </div>
    </Window>
  );
}
