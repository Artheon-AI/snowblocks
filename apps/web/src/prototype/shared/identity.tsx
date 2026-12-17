// PROTOTYPE ONLY. Marks for blocks, workspaces and people, shared by every shell.
import { ArrowUpRight, Bot, Workflow } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { PEOPLE, type Block, type Workspace } from "../data";

const tone = (hue: number, strength: number) =>
  hue === 0 ? "var(--foreground)" : `oklch(0.58 ${String(strength)} ${String(hue)})`;

/**
 * A block's mark.
 * - "plain": a bare icon for dense navigation rows (external apps get a small lettermark).
 * - "tile": a tinted square for launchers, cards and headers.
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
  const external = block.kind === "external" || !Icon;

  if (variant === "plain") {
    if (!external) return <Icon className={cn("size-4 shrink-0", className)} aria-hidden />;
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded-[5px] text-[9px] leading-none font-semibold text-background",
          className,
        )}
        style={{ background: tone(block.hue, 0.14) }}
      >
        {block.name.charAt(0)}
      </span>
    );
  }

  const box = {
    sm: "size-6 rounded-md [&_svg]:size-3.5 text-[11px]",
    md: "size-8 rounded-lg [&_svg]:size-4 text-xs",
    lg: "size-11 rounded-xl [&_svg]:size-5 text-base",
    xl: "size-14 rounded-2xl [&_svg]:size-6 text-xl",
  }[size];
  const style: CSSProperties = external
    ? { background: tone(block.hue, 0.14), color: "var(--background)" }
    : {
        background: `color-mix(in oklab, ${tone(block.hue, 0.16)} 14%, var(--background))`,
        color: `color-mix(in oklab, ${tone(block.hue, 0.16)} 72%, var(--foreground))`,
      };
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center font-semibold", box, className)}
      style={style}
    >
      {external ? block.name.charAt(0) : <Icon />}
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
    xs: "size-4 rounded-[5px] text-[8px]",
    sm: "size-5 rounded-md text-[9px]",
    md: "size-6 rounded-md text-[10px]",
    lg: "size-9 rounded-xl text-sm",
  }[size];
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center font-semibold tracking-tight text-white",
        box,
        className,
      )}
      style={{ background: `oklch(0.52 0.14 ${String(workspace.hue)})` }}
    >
      {workspace.short}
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
    size === "sm" ? "size-5 text-[9px] [&_svg]:size-3" : "size-7 text-[11px] [&_svg]:size-3.5";
  if (who.type === "person") {
    const person = PEOPLE.find((entry) => entry.name === who.name);
    const initials =
      person?.initials ??
      who.name
        .split(" ")
        .map((part) => part.charAt(0))
        .slice(0, 2)
        .join("");
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-muted font-medium text-foreground",
          box,
          className,
        )}
      >
        {initials}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full border bg-background text-muted-foreground",
        box,
        className,
      )}
    >
      {who.type === "agent" ? <Bot /> : <Workflow />}
    </span>
  );
}
