// PROTOTYPE ONLY. Marks for blocks, workspaces and people, shared by every shell.
import { ArrowUpRight, Bot, Workflow } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Block, Workspace } from "../data";

/** The palette, in hue order. A block, folder or workspace is painted in one of these. */
const PALETTE: [name: string, hue: number][] = [
  ["red", 27],
  ["orange", 50],
  ["amber", 84],
  ["green", 152],
  ["teal", 200],
  ["blue", 250],
  ["violet", 292],
  ["pink", 345],
];

/**
 * Names the palette colour nearest a hue, for theme.css to paint (`.tile`, `.swatch`).
 * Hue 0 means no colour: the slate.
 */
export function paletteProps(hue: number): { "data-c"?: string } {
  if (hue === 0) return {};
  const distance = (to: number) => Math.min(Math.abs(hue - to), 360 - Math.abs(hue - to));
  const [name] = PALETTE.reduce((best, entry) =>
    distance(entry[1]) < distance(best[1]) ? entry : best,
  );
  return { "data-c": name };
}

/** The same colour as a CSS value, for a wash or a glyph in it. */
export function paletteColor(hue: number): string {
  return `var(--p-${paletteProps(hue)["data-c"] ?? "slate"})`;
}

/**
 * A block's mark.
 * - "plain": a bare icon for dense navigation rows (external apps get a small lettermark).
 * - "tile": a small square for launchers, cards and headers, drawn like the tile in the rail.
 */
export function BlockIcon({
  block,
  variant = "plain",
  size = "md",
  className,
}: {
  block: Block;
  variant?: "plain" | "tile";
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const Icon = block.icon;
  const letter = Array.from(block.name)[0]?.toUpperCase();

  if (variant === "plain") {
    // An external block keeps its colour in a row, where its icon alone would look native.
    if (Icon && block.kind !== "external")
      return <Icon className={cn("size-4 shrink-0", className)} aria-hidden />;
    return (
      <span
        aria-hidden
        className={cn(
          "tile grid size-4 shrink-0 place-items-center rounded-(--r-xs) text-[9px] leading-none font-semibold [&_svg]:size-2.5!",
          className,
        )}
        {...paletteProps(block.hue)}
      >
        {Icon ? <Icon /> : letter}
      </span>
    );
  }

  const box = {
    sm: "size-6 rounded-md [&_svg]:size-3.5 text-[11px]",
    md: "size-8 rounded-lg [&_svg]:size-4 text-xs",
    lg: "size-11 rounded-xl [&_svg]:size-5 text-base",
    xl: "size-14 rounded-2xl [&_svg]:size-6 text-xl",
  }[size];
  return (
    <span
      aria-hidden
      className={cn("tile grid shrink-0 place-items-center font-semibold", box, className)}
      {...paletteProps(block.hue)}
    >
      {Icon ? <Icon /> : letter}
    </span>
  );
}

/** The mark that says "this opens outside Snowblocks". */
export function OpensOutside({ className }: { className?: string }) {
  return (
    <ArrowUpRight
      className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
      aria-label="Opens outside Snowblocks"
    />
  );
}

export function WorkspaceAvatar({
  workspace,
  size = "md",
  className,
}: {
  workspace: Workspace;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const box = {
    xs: "size-4 rounded-sm text-[9px]",
    sm: "size-5 rounded-md text-xs",
    // The size it has in the list of workspaces.
    md: "size-(--pick-mark) rounded-lg text-(length:--pick-letter)",
    lg: "size-9 rounded-lg text-sm",
  }[size];
  return (
    <span
      aria-hidden
      className={cn(
        "swatch grid shrink-0 place-items-center font-semibold uppercase",
        box,
        className,
      )}
      {...paletteProps(workspace.hue)}
    >
      {Array.from(workspace.name)[0]}
    </span>
  );
}

/** A round avatar for a person, the personal agent or an automation. */
export function ActorAvatar({
  who,
  size = "md",
  className,
}: {
  who: { type: "person" | "agent" | "automation" | "block" | "instance"; name: string };
  size?: "sm" | "md";
  className?: string;
}) {
  const box =
    size === "sm" ? "size-5 text-[10px] [&_svg]:size-3" : "size-7 text-xs [&_svg]:size-3.5";
  if (who.type === "person") {
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-wash-press font-medium text-foreground uppercase",
          box,
          className,
        )}
      >
        {Array.from(who.name)[0]}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full border border-hair-2 bg-card text-icon",
        box,
        className,
      )}
    >
      {who.type === "agent" ? <Bot /> : <Workflow />}
    </span>
  );
}
