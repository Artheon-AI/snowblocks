import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Hover is a change of fill with no fade, and the press gives a little: both read as speed.
const buttonVariants = cva(
  "group/button press inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[inset_0_1px_0_oklch(100%_0_0/0.14),var(--sh-card)] hover:bg-primary/88",
        outline:
          "border-hair-2 bg-card text-foreground shadow-(--sh-card) hover:bg-(--card-hover) aria-expanded:bg-(--card-hover)",
        secondary:
          "bg-(--wash-on) text-foreground hover:bg-(--wash-press) aria-expanded:bg-(--wash-press)",
        ghost:
          "text-foreground hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) [&_svg:not([class*='text-'])]:text-icon hover:[&_svg:not([class*='text-'])]:text-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/16 focus-visible:outline-destructive/50",
        link: "text-acc-ink underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-(--ctl) gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-(--ctl-xs) gap-1 rounded-md px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-(--ctl-sm) gap-1 rounded-lg px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-(--ctl-lg) gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-(--ctl)",
        "icon-xs": "size-(--ctl-xs) rounded-md [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-(--ctl-sm) rounded-lg",
        "icon-lg": "size-(--ctl-lg)",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
