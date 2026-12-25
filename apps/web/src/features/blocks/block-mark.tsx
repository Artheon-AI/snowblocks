import { ArrowUpRight } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";
import type { Shown } from "@/sync/edits";
import { appOf, logoOf, type App } from "./apps";
import { glyphs } from "./catalog";

/** An app's logo as its owner drew it. What holds it is a `plate`, see globals.css. */
export function Logo({ app }: { app: App }) {
  return (
    <img
      src={logoOf(app)}
      alt=""
      draggable={false}
      data-full={app.fit >= 1 ? "" : undefined}
      data-square={app.fit === 0.64 ? "" : undefined}
      style={{ "--fit": app.fit } as CSSProperties}
    />
  );
}

/**
 * A block's picture: the logo of its app, a symbol or the first letter of its name. The letter
 * also stands for an app or a symbol that only a newer version of Snowblocks knows.
 */
export function BlockMark({
  block: { name, app: id, paint, glyph, progress },
  className,
}: {
  block: Pick<Shown, "name" | "app" | "paint" | "glyph" | "progress">;
  className?: string;
}) {
  const app = glyph === "logo" ? appOf(id) : undefined;
  const Icon = glyph && glyph !== "logo" && glyphs[glyph]?.icon;
  return (
    <span
      aria-hidden
      data-c={paint}
      data-progress={progress}
      className={cn(
        app ? "plate" : "tile",
        "grid size-4 shrink-0 place-items-center rounded-xs text-[9px] leading-none font-semibold uppercase [--plate-zoom:1.35] [&_svg]:size-2.5",
        className,
      )}
    >
      {app ? <Logo app={app} /> : Icon ? <Icon /> : Array.from(name.trim())[0]}
    </span>
  );
}

export function OpensOutside({ className }: { className?: string }) {
  return <ArrowUpRight aria-hidden className={cn("size-3.5 shrink-0", className)} />;
}
