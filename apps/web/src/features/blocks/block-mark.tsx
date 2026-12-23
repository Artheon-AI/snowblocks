import { ArrowUpRight } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Shown } from "@/sync/edits";
import { glyphs } from "./catalog";

export function BlockMark({
  block: { name, paint, glyph, progress },
  className,
}: {
  block: Pick<Shown, "name" | "paint" | "glyph" | "progress">;
  className?: string;
}) {
  const Icon = glyph && glyphs[glyph].icon;
  return (
    <span
      aria-hidden
      data-c={paint}
      data-progress={progress}
      className={cn(
        "tile grid size-4 shrink-0 place-items-center rounded-xs text-[9px] leading-none font-semibold uppercase [&_svg]:size-2.5",
        className,
      )}
    >
      {Icon ? <Icon /> : Array.from(name.trim())[0]}
    </span>
  );
}

export function OpensOutside({ className }: { className?: string }) {
  return <ArrowUpRight aria-hidden className={cn("size-3.5 shrink-0", className)} />;
}
