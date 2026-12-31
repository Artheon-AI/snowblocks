import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Sent } from "@/sync/records/lines";
import { useLine } from "./lines";

/** The reason has to be seen beside it, however long the name is. */
const shortened = (name: string) => (name.length > 80 ? `${name.slice(0, 80).trimEnd()}…` : name);

/** Those that somebody added in a line or a form and that are not saved, with what to do about each. */
export function NotAdded({
  line,
  isFree,
  isNarrow = false,
  change,
  className,
}: {
  /** The name of the line that they are from, see `useLine`. */
  line: string;
  /** Nothing new is typed there, so one of these can go back to be changed. */
  isFree: boolean;
  /** It stands in a column, so its buttons go below its words. */
  isNarrow?: boolean;
  change: (it: Sent) => void;
  className?: string;
}) {
  const { beside } = useSource();
  const { sent, save, drop } = useLine(line);
  return sent
    .filter(({ problem }) => problem)
    .map((it) => (
      <div
        key={it.operation}
        role="alert"
        className={cn(
          "flex min-h-(--line-h) items-center gap-2",
          isNarrow ? "flex-wrap" : "max-sm:flex-wrap max-sm:py-(--space-1-5)",
          className,
        )}
      >
        <span aria-hidden className="mx-[5px] size-1.5 shrink-0 rounded-full bg-mark-amber" />
        <span
          className={cn(
            "min-w-0 flex-1 text-pretty wrap-anywhere",
            isNarrow ? "basis-4/5" : "max-sm:basis-4/5",
          )}
        >
          <span className="font-medium">{shortened(it.called)}</span>{" "}
          <span className="text-text-2">{it.problem}</span>
        </span>
        {(it.isUnknown || it.ready) && (
          <Button variant="outline" size="sm" onClick={() => void save(it)}>
            Try again
          </Button>
        )}
        {it.has && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              drop(it);
              beside(it.has!.kind as RecordKind, it.has!.id);
            }}
          >
            Open
          </Button>
        )}
        {!it.isUnknown && isFree && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              drop(it);
              change(it);
            }}
          >
            Edit
          </Button>
        )}
        <Button
          variant="tool"
          size="icon-sm"
          aria-label={`Leave out ${it.called}`}
          title="Leave it out"
          onClick={() => drop(it)}
        >
          <X aria-hidden />
        </Button>
      </div>
    ));
}
