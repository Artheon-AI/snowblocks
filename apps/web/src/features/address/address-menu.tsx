import { Menu } from "@base-ui/react/menu";
import { Check, Copy, Globe, Laptop, Settings2, SquareArrowOutUpRight } from "lucide-react";
import { useRef } from "react";

import { useCopy } from "@/components/copy";
import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { LaunchFailure, useLaunch } from "@/components/outside";
import { host, useDesktop } from "@/lib/desktop";
import { useNarrow } from "@/lib/narrow";
import { cn } from "@/lib/utils";
import { noteOf, type useAddresses } from "./queries";

type Known = ReturnType<typeof useAddresses>;

function Row({ address, note }: { address: string; note: string }) {
  const { said, copied, copy } = useCopy("https://" + address);
  const Icon = copied ? Check : Copy;
  return (
    <MenuItem closeOnClick={false} aria-label={`Copy ${address}`} onClick={copy}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{address}</span>
        <span role="status" className="truncate text-xs text-text-2">
          {said ?? note}
        </span>
      </span>
      <Icon aria-hidden className={copied ? "text-mark-green" : "text-icon"} />
    </MenuItem>
  );
}

/** Where people open this instance, to copy it. Whoever may change it gets there from here. */
export function AddressMenu({
  addresses: { hosts, reach, domain, ip },
  manage,
  className,
}: {
  addresses: Known;
  /** Open the settings of the address. Only for an instance administrator. */
  manage: ((from: Element | null) => void) | undefined;
  className: string;
}) {
  const connection = useDesktop()?.connection;
  const { failure, launch } = useLaunch();
  const main = hosts[0] ?? "This machine";
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Menu.Root>
      <Menu.Trigger
        ref={trigger}
        aria-label={`Address: ${main}`}
        title={main}
        className={className}
      >
        {hosts.length ? <Globe /> : <Laptop />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} collisionPadding={8}>
          <Menu.Popup className={cn(menuSurface, "w-64")}>
            {!hosts.length && (
              <p className="px-2 py-(--space-1-5) text-pretty text-text-2">
                Only this machine can open it.
              </p>
            )}
            {hosts.map((address) => (
              <Row key={address} address={address} note={noteOf(address, reach)} />
            ))}
            {!!hosts.length && (connection || (manage && ip)) && <MenuRule />}
            {!!hosts.length && connection && (
              <MenuItem
                closeOnClick={false}
                onClick={() => launch(() => host.openInstance(connection.id))}
              >
                <SquareArrowOutUpRight aria-hidden />
                <span>
                  Open in browser
                  <LaunchFailure error={failure} />
                </span>
              </MenuItem>
            )}
            {manage && ip && (
              <MenuItem onClick={() => manage(trigger.current)}>
                {domain ? <Settings2 aria-hidden /> : <Globe aria-hidden />}
                {domain ? "Address settings" : "Use your own domain"}
              </MenuItem>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** A phone has no title bar, so the account menu has it there. */
export function PhoneAddress({ addresses: { hosts } }: { addresses: Known }) {
  const main = hosts[0];
  const { said, copied, copy } = useCopy("https://" + main);
  if (!useNarrow() || !main) return null;
  return (
    <MenuItem closeOnClick={false} aria-label="Copy address" onClick={copy}>
      {copied ? <Check aria-hidden className="text-mark-green" /> : <Globe aria-hidden />}
      <span role="status">{said ?? "Copy address"}</span>
    </MenuItem>
  );
}
