import { Popover } from "@base-ui/react/popover";
import { CircleQuestionMark } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

/**
 * A detail that few people need, behind a question mark. `label` says what it is about.
 * What everyone needs belongs on the screen, and what nobody needs belongs nowhere.
 */
export function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  /** A press opens it by itself, so the focus it brings must not do so before. */
  const pressing = useRef(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        openOnHover
        delay={150}
        aria-label={label}
        onPointerDown={() => (pressing.current = true)}
        onClick={() => (pressing.current = false)}
        onFocus={() => {
          if (!pressing.current) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        className="relative inline-grid size-5 shrink-0 cursor-help place-items-center rounded-full align-middle text-icon hover:text-foreground max-sm:-m-3 max-sm:size-11 sm:after:absolute sm:after:-inset-1.5 sm:after:content-['']"
      >
        <CircleQuestionMark aria-hidden className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} collisionPadding={12} className="z-50">
          {/* The keyboard stays on the question mark, and a screen reader hears this once. */}
          <Popover.Popup
            initialFocus={false}
            finalFocus={false}
            className="surface-pop max-w-64 rounded-xl px-3 py-2 text-sm text-pretty outline-none"
          >
            <Popover.Description render={<p role="status" />}>{children}</Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
