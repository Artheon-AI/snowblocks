import { Link } from "lucide-react";
import { useId, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Editor } from "./editor";
import type { NoLink } from "./linking";

const says: Record<NoLink, string> = {
  address: "This is not an address.",
  changed: "These words have changed. Close this and choose them again.",
};

/** The button "Link", with the form for an address. What is chosen in the text becomes the link. */
export function LinkForm({ editor }: { editor: RefObject<Editor | null> }) {
  const [isOpen, setOpen] = useState(false);
  const [why, setWhy] = useState<NoLink>();
  const field = useRef<HTMLInputElement>(null);
  const about = useId();
  function change(open: boolean) {
    if (open) editor.current?.beginLink();
    else editor.current?.endLink();
    setWhy(undefined);
    setOpen(open);
  }
  return (
    <Popover open={isOpen} onOpenChange={change}>
      <PopoverTrigger
        render={
          <Button
            variant="tool"
            size="icon-xs"
            aria-label="Link"
            title="Link"
            tabIndex={-1}
            // The cursor stays in the text.
            onMouseDown={(event) => event.preventDefault()}
          />
        }
      >
        <Link />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-2.5"
        initialFocus={field}
        finalFocus={() => {
          editor.current?.resume();
          return false;
        }}
        // Esc closes the form and nothing around it, and letters are no keys of the page.
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            change(false);
          }
          if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
        }}
      >
        <form
          noValidate
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const typed = field.current!.value.trim();
            const no = typed ? editor.current?.link(typed) : undefined;
            if (no) return setWhy(no);
            change(false);
          }}
        >
          <input
            ref={field}
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-label="Address"
            aria-invalid={!!why}
            aria-describedby={why && about}
            placeholder="halden-robotics.example"
            onChange={() => setWhy(undefined)}
            className="surface-field h-(--ctl-sm) min-w-0 flex-1 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:h-11 max-sm:text-base"
          />
          <Button type="submit" size="sm" className="max-sm:h-11">
            Link
          </Button>
        </form>
        {why && (
          <p role="alert" id={about} className="px-1 pt-1.5 pb-0.5 text-sm text-text-2">
            {says[why]}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
