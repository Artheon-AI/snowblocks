import { cn } from "@/lib/utils";

const letters = new Intl.Segmenter();

/** Stands for a person or a company where their name is beside it. A person's is round. */
export function RecordMark({
  kind,
  name,
  className,
}: {
  kind: string;
  /** Missing until it is read. */
  name: string | undefined;
  className?: string;
}) {
  const [first] = letters.segment(name ?? "");
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center bg-(--wash-press) text-[10px] leading-none font-medium text-foreground uppercase",
        kind === "company" ? "rounded-[22%] font-semibold" : "rounded-full",
        className,
      )}
    >
      {first?.segment}
    </span>
  );
}
