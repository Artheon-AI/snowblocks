import { cn } from "@/lib/utils";

/** The sign of one of our own blocks, in the colour of the text around it. */
export function Mark({ src, className }: { src: string; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ maskImage: `url("${src}")` }}
      className={cn("block size-5 bg-current mask-contain mask-center mask-no-repeat", className)}
    />
  );
}
