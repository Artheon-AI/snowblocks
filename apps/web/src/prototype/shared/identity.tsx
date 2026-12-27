// PROTOTYPE ONLY. Marks for blocks, workspaces and people, shared by every shell.
import { ArrowUpRight, Bot, Workflow } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { appOf, logoOf, SQUARE, type App } from "../apps";
import { useArtwork } from "../artwork";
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

/** The logo of a third-party app. Whatever holds it is a `plate`, see theme.css. */
export function Logo({ app }: { app: App }) {
  return (
    <img
      src={logoOf(app)}
      alt=""
      draggable={false}
      data-full={app.fit >= 1 ? "" : undefined}
      data-square={app.fit === SQUARE ? "" : undefined}
      style={{ "--fit": app.fit } as CSSProperties}
    />
  );
}

/** The app whose logo a block has. Missing once somebody picked another picture for it. */
export const logoAppOf = (block: Block): App | undefined =>
  block.glyph === undefined ? appOf(block.app) : undefined;

/** A small plate needs less air around its logo. */
const SMALL_PLATE = "[--plate-zoom:1.24]";
/** Tokens of the look, in section 6b of theme.css. "shelf" is a tile in the windows that add. */
const BOX = {
  sm: "size-(--mark-sm) rounded-md [&_svg]:size-[58%] text-[11px]",
  md: "size-(--mark-md) rounded-lg [&_svg]:size-1/2 text-xs",
  lg: "size-(--mark-lg) rounded-xl [&_svg]:size-[45%] text-base",
  shelf:
    "size-(--shelf-logo) rounded-(--shelf-r) [&_svg]:size-[45%] text-(length:--shelf-letter) leading-none",
};

/** An app that is not a block here yet, drawn like the block it would be. */
export function AppIcon({
  app,
  size = "md",
  className,
}: {
  app: App;
  size?: keyof typeof BOX | "xs";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "plate grid shrink-0 place-items-center",
        size === "xs" ? "size-5 rounded-(--r-md)" : BOX[size],
        (size === "xs" || size === "sm") && SMALL_PLATE,
        className,
      )}
    >
      <Logo app={app} />
    </span>
  );
}

/**
 * A block's mark.
 * - "plain": a bare icon for dense navigation rows. An external block keeps its logo or colour.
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
  size?: keyof typeof BOX;
  className?: string;
}) {
  const art = useArtwork(block, variant === "plain");
  if (art)
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center",
          variant === "plain" ? "size-4 rounded-(--r-xs)" : BOX[size],
          className,
        )}
      >
        {art}
      </span>
    );
  const app = logoAppOf(block);
  const Icon = block.icon;
  const letter = Array.from(block.name)[0]?.toUpperCase();

  if (app && variant === "plain") {
    return (
      <span
        aria-hidden
        className={cn(
          "plate grid size-4 shrink-0 place-items-center rounded-(--r-xs) [--plate-zoom:1.35]",
          className,
        )}
      >
        <Logo app={app} />
      </span>
    );
  }
  if (app) return <AppIcon app={app} size={size} {...(className ? { className } : {})} />;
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

  return (
    <span
      aria-hidden
      className={cn("tile grid shrink-0 place-items-center font-semibold", BOX[size], className)}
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
