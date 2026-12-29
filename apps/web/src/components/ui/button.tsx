import { Button as BaseButton } from "@base-ui/react/button";
import type { BaseUIEvent } from "@base-ui/react/types";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  [
    "press inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium select-none",
    "disabled:pointer-events-none disabled:opacity-45 aria-disabled:cursor-wait aria-disabled:opacity-45",
    "[&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline: "border border-hair bg-card shadow-(--sh-card) hover:bg-(--card-hover)",
        ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
        /** Quieter than a button with a border: tools beside each other over a table. */
        tool: "font-normal text-foreground hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) [&_svg]:text-icon hover:[&_svg]:text-foreground",
        secondary: "bg-(--wash-on) hover:bg-(--wash-press)",
        destructive: "bg-destructive/10 text-destructive hover:bg-destructive/16",
      },
      size: {
        default: "h-(--ctl) px-3",
        sm: "h-(--ctl-sm) gap-1 px-2.5 has-[>svg:first-child]:pl-2",
        xs: "h-(--ctl-xs) gap-1 rounded-md px-2 text-xs max-sm:h-9",
        lg: "h-(--ctl-lg) px-4",
        // Only an icon, in a toolbar or a row. A finger needs more room.
        "icon-xs": "size-(--ctl-xs) rounded-md px-0 max-sm:size-9",
        "icon-sm": "size-(--ctl-sm) px-0 [&_svg]:size-4 max-sm:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export type ButtonProps = ComponentProps<typeof BaseButton> & VariantProps<typeof buttonVariants>;

/** A dimmed button keeps the keyboard, and only what would press it is nothing for the page. */
const passKeys = (event: BaseUIEvent<KeyboardEvent<HTMLButtonElement>>) => {
  if (event.key !== "Enter" && event.key !== " ") event.preventBaseUIHandler();
};

export function Button({ className, variant, size, ...props }: ButtonProps) {
  const isDimmed = props.disabled && props.focusableWhenDisabled && !props.render;
  return (
    <BaseButton
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
      {...(isDimmed && { render: <button onKeyDown={passKeys} /> })}
    />
  );
}
