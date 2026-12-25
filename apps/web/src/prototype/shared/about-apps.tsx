// PROTOTYPE ONLY. What an external app is, said the same way wherever someone picks one.
import { CircleHelp } from "lucide-react";

import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from "../ui/popover";

/** The question mark opens under the pointer, on a tap and from the keyboard. */
export function AboutApps() {
  return (
    <>
      Open the apps you already use from here. Your agent knows about them{" "}
      <span className="whitespace-nowrap">
        too.{" "}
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
                For example, you use Attio as your CRM and don’t want to move to ours, or you keep
                company knowledge in Google Drive as well.
              </span>
              <span>
                Add the app here, and your agent sees through Snowblocks MCP what you use it for. It
                works in the app itself through the app’s official MCP server, which you connect to
                your agent.
              </span>
            </PopoverDescription>
          </PopoverContent>
        </Popover>
      </span>
    </>
  );
}
