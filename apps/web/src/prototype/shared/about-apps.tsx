// PROTOTYPE ONLY. What an external app is, said the same way wherever someone picks one.
import { CircleHelp } from "lucide-react";

import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from "../ui/popover";

/** The question mark opens under the pointer, on a tap and from the keyboard. */
export function AboutApps() {
  return (
    <>
      What you already use opens in its own app or your browser, and Snowblocks keeps all your
      go-to-market tools in one place. Your agent knows which app you use for a{" "}
      <span className="whitespace-nowrap">
        job.{" "}
        <Popover>
          <PopoverTrigger
            openOnHover
            delay={150}
            closeDelay={150}
            aria-label="How your agent works with an app"
            className="relative -my-1.5 inline-grid size-6 place-items-center rounded-md align-middle text-icon outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid data-popup-open:text-foreground max-sm:after:absolute max-sm:after:-inset-2.5"
          >
            <CircleHelp className="size-4" aria-hidden />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-80 p-(--space-3-5)">
            <PopoverDescription className="flex flex-col gap-(--space-2) text-pretty text-foreground">
              <span>
                Say you use Attio for CRM. Your agent works through Snowblocks MCP, so it sees that.
                It then works in Attio itself, through Attio’s official MCP server, which you
                connect to your agent yourself.
              </span>
              <span>
                Snowblocks never sees your data or password there. Not every app has a server like
                that.
              </span>
            </PopoverDescription>
          </PopoverContent>
        </Popover>
      </span>
    </>
  );
}
