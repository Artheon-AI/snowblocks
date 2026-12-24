// PROTOTYPE ONLY. The address people open Snowblocks at, and the globe beside Help that shows it.
import { Check, Copy, Globe, Laptop, Settings2, SquareArrowOutUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { INSTANCES } from "../data";
import { openSettings, useDevice, useWorkspace } from "../nav";
import { store } from "../state";
import { getTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

// ---------------------------------------------------------------- the address itself

export const SERVER_IP = "203.0.113.24";
export const ADDRESS_SETTINGS = "instance/address";

const MAIN = INSTANCES[0];
const ORIGINAL = MAIN && { host: MAIN.host, kind: MAIN.kind, name: MAIN.name };
let typedDomain: string | null = null;

/** Everything reads the instance's host, so the "Address" tweak is written onto it here. */
function applyAddress(): void {
  if (!MAIN || !ORIGINAL) return;
  const state = getTweak("domain");
  MAIN.kind = state === "local" ? "local" : "server";
  MAIN.name = state === "local" ? "This computer" : ORIGINAL.name;
  MAIN.host =
    state === "local" ? "localhost" : state === "ip" ? SERVER_IP : (typedDomain ?? ORIGINAL.host);
}
store.subscribe(applyAddress);
applyAddress();

/** The domain typed in Settings becomes the instance's address for the rest of the session. */
export function rememberDomain(domain: string | null): void {
  typedDomain = domain;
}

export type Address = {
  kind: "domain" | "ip" | "local";
  /** What people are given: the domain, or the IP address until there is one. */
  main: string;
};

export function useAddress(): Address {
  useTweak("domain");
  const { instance } = useWorkspace();
  if (instance.kind === "local") return { kind: "local", main: "This computer" };
  return { kind: instance.host === SERVER_IP ? "ip" : "domain", main: instance.host };
}

type Row = { address: string; note: string };

function rowsOf({ kind, main }: Address): Row[] {
  if (kind === "local") return [];
  if (kind === "ip") return [{ address: SERVER_IP, note: "Your server's IP address" }];
  return [
    { address: main, note: "Your domain" },
    { address: SERVER_IP, note: "Your server's IP address" },
  ];
}

function useCopy(address: string): [copied: boolean, copy: () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return [
    copied,
    () => {
      try {
        void navigator.clipboard.writeText(`https://${address}`).catch(() => undefined);
      } catch {
        // The device frame can refuse the clipboard. The prototype carries on.
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    },
  ];
}

// ---------------------------------------------------------------- the menu

/** Everyone can copy the address. Only an administrator can change it. */
export const useAdministrator = () => useTweak("role") === "admin";

function MenuRow({ row }: { row: Row }) {
  const [copied, copy] = useCopy(row.address);
  return (
    <DropdownMenuItem
      closeOnClick={false}
      onClick={copy}
      aria-label={`Copy ${row.address}`}
      className="gap-3 py-(--space-1-5)"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{row.address}</span>
        <span className="truncate text-xs text-muted-foreground" aria-live="polite">
          {copied ? "Copied" : row.note}
        </span>
      </span>
      {copied ? <Check className="text-success" /> : <Copy />}
    </DropdownMenuItem>
  );
}

/** One icon beside Help, in every view. Its tooltip is the address. */
export function AddressMenu({ className }: { className: string }) {
  const address = useAddress();
  const app = useTweak("host") === "app";
  const administrator = useAdministrator();
  const [open, setOpen] = useState(false);
  const local = address.kind === "local";
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Address: ${address.main}`}
                  className={className}
                >
                  {local ? <Laptop /> : <Globe />}
                </Button>
              }
            />
          }
        />
        <TooltipContent>{address.main}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        <DropdownMenuGroup>
          {local && (
            <p className="px-2 py-1.5 text-sm text-pretty text-muted-foreground">
              Only this computer can open it.
            </p>
          )}
          {rowsOf(address).map((row) => (
            <MenuRow key={row.address} row={row} />
          ))}
        </DropdownMenuGroup>
        {!local && (app || administrator) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {app && (
                <DropdownMenuItem
                  onClick={() =>
                    toast(`${address.main} opened in your browser`, { id: "address-open" })
                  }
                >
                  <SquareArrowOutUpRight />
                  Open in browser
                </DropdownMenuItem>
              )}
              {administrator && (
                <DropdownMenuItem onClick={() => openSettings(ADDRESS_SETTINGS)}>
                  {address.kind === "ip" ? <Globe /> : <Settings2 />}
                  {address.kind === "ip" ? "Use your own domain" : "Address settings"}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A phone has no title bar, so the account menu holds the address there. */
export function PhoneAddress() {
  const address = useAddress();
  const [copied, copy] = useCopy(address.main);
  if (useDevice() !== "phone" || address.kind === "local") return null;
  return (
    <DropdownMenuItem closeOnClick={false} onClick={copy}>
      {copied ? <Check className="text-success" /> : <Globe />}
      <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
      <span className="ml-auto truncate pl-4 text-xs text-muted-foreground">{address.main}</span>
    </DropdownMenuItem>
  );
}
