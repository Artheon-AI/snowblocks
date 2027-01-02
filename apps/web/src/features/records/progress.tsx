import { cn } from "@/lib/utils";

/** A thin line for how far something is. */
export const Progress = ({
  label,
  all,
  done,
  className,
}: {
  label: string;
  all: number;
  done: number;
  className?: string;
}) => (
  <div
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={all}
    aria-valuenow={done}
    className={cn("h-1 overflow-hidden rounded-full bg-(--wash-press)", className)}
  >
    <div
      className="h-full origin-left bg-foreground transition-transform motion-reduce:transition-none"
      style={{ transform: `scaleX(${String(all ? done / all : 0)})` }}
    />
  </div>
);
