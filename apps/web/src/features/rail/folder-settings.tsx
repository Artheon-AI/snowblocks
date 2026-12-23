import { Input } from "@base-ui/react/input";
import { useState } from "react";

import { Choices, field, FormWindow, option } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { paints, type Paint } from "@/features/blocks/catalog";
import type { Act, Folder } from "@/sync/layout";

const characters = (value: string) => Array.from(value.trim()).length;
/** The name and colour of a folder. */
export function FolderSettings({
  folder,
  act,
  close,
  finalFocus,
}: {
  folder: Folder;
  act: (act: Act) => void;
  close: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  // What this window opened with, so that only what the person changes is changed.
  const [opened] = useState(folder);
  const [name, setName] = useState(folder.name);
  const [paint, setPaint] = useState(folder.paint ?? null);
  const [refused, setRefused] = useState(false);
  const invalid = characters(name) < 1 || characters(name) > 100 || /\p{Cc}/u.test(name.trim());
  return (
    <FormWindow
      title="Folder settings"
      description="Only you see this folder."
      finalFocus={finalFocus}
    >
      <form
        className="flex flex-col gap-(--space-4)"
        onSubmit={(event) => {
          event.preventDefault();
          if (invalid) {
            setRefused(true);
            event.currentTarget.querySelector<HTMLInputElement>('[name="name"]')?.focus();
            return;
          }
          const next = {
            name: name === opened.name ? folder.name : name.trim(),
            paint: paint === (opened.paint ?? null) ? folder.paint : paint,
          };
          act({ dress: folder.folder_id, ...next });
          close();
        }}
      >
        <label className="flex flex-col gap-(--space-1-5) font-medium">
          Folder name
          <Input
            name="name"
            autoComplete="off"
            value={name}
            aria-invalid={refused && invalid}
            aria-describedby={refused && invalid ? "folder-name-error" : undefined}
            className={field}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {refused && invalid && (
          <p id="folder-name-error" role="alert" className="-mt-(--space-2) text-destructive">
            Use 1 to 100 characters.
          </p>
        )}
        <Choices legend="Folder colour" readOnly={false}>
          {[null, ...(Object.keys(paints) as Paint[])].map((value) => {
            const label = value ? paints[value] : "No colour";
            return (
              <label key={label} className={option} title={label}>
                <input
                  type="radio"
                  name="paint"
                  className="peer sr-only"
                  aria-label={label}
                  checked={paint === value}
                  onChange={() => setPaint(value)}
                />
                <span
                  aria-hidden
                  data-c={value ?? undefined}
                  className={
                    (value ? "tile" : "border border-dashed border-hair-3") +
                    " size-5 rounded-md peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-foreground"
                  }
                />
              </label>
            );
          })}
        </Choices>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={close}
          >
            Cancel
          </Button>
          <Button type="submit" className="max-sm:h-11 max-sm:flex-1">
            Save
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}
