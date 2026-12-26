import { Menu } from "@base-ui/react/menu";
import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { CopyButton } from "@/components/copy";
import { Field, heldUp } from "@/components/field";
import { MenuItem, menuSurface } from "@/components/menu";
import { LaunchFailure, useLaunch } from "@/components/outside";
import { Button, buttonVariants } from "@/components/ui/button";
import { askRestAgain } from "@/features/instance/queries";
import type { Problem } from "@/lib/api";
import { host, useDesktop } from "@/lib/desktop";
import { continueHere, useHeldFocus } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useWhileShown } from "@/lib/while-shown";
import { checkDomain, connectDomain, domainIn, recordName, removeDomain } from "./domain";
import { addressKey, noteOf, useAddresses, type Addresses } from "./queries";

type Props = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  /** Whether this person may change the domain. */
  admin: boolean;
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
};

/** This page at another address of the instance. */
const hereAt = (address: string) =>
  "https://" + address + window.location.pathname + window.location.search;

/** Where people open the instance. An administrator adds a domain of their own here. */
export function AddressSettings({ client, actor, admin, signedOut, recheck }: Props) {
  const whileShown = useWhileShown();
  const cache = useQueryClient();
  const desktop = useDesktop();
  const place = { client, actor, signedOut: () => whileShown(signedOut) };
  const { hosts, reach, domain, ip } = useAddresses(client, actor, place.signedOut);
  const [changing, setChanging] = useState(false);
  /** It was added a moment ago. */
  const [added, setAdded] = useState(false);
  const removing = useRef(false);
  const [notRemoved, setNotRemoved] = useState<Problem>();
  const changeable = admin && !!ip;
  const heading = useRef<HTMLHeadingElement>(null);
  const onFocus = useHeldFocus(heading);

  /** Also after someone closed the settings, because this tab may be at an address that is gone. */
  function changed(next: string | null) {
    const before = domain;
    cache.setQueryData<Addresses>(addressKey(actor), (old) => old && { ...old, domain: next });
    setChanging(false);
    setNotRemoved(undefined);
    setAdded(!!next);
    // The instance does not answer at the address of this page any more.
    if (before === window.location.host && ip) window.location.assign(hereAt(next ?? ip));
    // Other answers carry an address too, such as the one that links for new people begin with.
    else void askRestAgain(cache);
  }
  /** Look at what counts now, which nobody knows after a lost answer. */
  function failed(why: Problem) {
    if (why === "forbidden") whileShown(recheck);
    void askRestAgain(cache);
  }
  async function remove(domain: string) {
    if (removing.current) return;
    removing.current = true;
    const why = await removeDomain(place, domain);
    removing.current = false;
    if (!why) return changed(null);
    setNotRemoved(why);
    failed(why);
  }
  return (
    <section aria-labelledby="address" className="flex flex-col gap-(--space-3)" onFocus={onFocus}>
      <h2
        ref={heading}
        id="address"
        tabIndex={-1}
        className="type-title w-fit text-lg outline-none"
      >
        Address
      </h2>
      <ul
        aria-label="Address"
        className="surface-card divide-y divide-hair rounded-xl px-(--space-4)"
      >
        {!hosts.length && <Row title="This machine" note="Nobody else can open it" />}
        {hosts.map((address) => (
          <Row key={address} title={address} note={noteOf(address, reach)}>
            <CopyButton text={"https://" + address} what={address} />
            {address === domain && changeable && !desktop && (
              <Menu.Root>
                <Menu.Trigger
                  aria-label={"More for " + address}
                  className="press grid size-(--ctl-sm) place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11 [&_svg]:size-4"
                >
                  <MoreHorizontal />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
                    <Menu.Popup className={cn(menuSurface, "w-40")}>
                      <MenuItem onClick={() => setChanging(true)}>Change</MenuItem>
                      <MenuItem onClick={() => void remove(domain)}>Remove</MenuItem>
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            )}
          </Row>
        ))}
        {domain && !desktop && domain !== window.location.host && (
          <li className="py-(--space-3)">
            {/* It has a session of its own there, so they sign in once more. */}
            <a
              ref={added ? continueHere : undefined}
              href={hereAt(domain)}
              className={cn(buttonVariants(), "max-w-full max-sm:h-11 max-sm:w-full")}
            >
              <span className="truncate">Continue at {domain}</span>
            </a>
          </li>
        )}
      </ul>
      <p role="status" className="sr-only">
        {added && `Snowblocks is at ${domain} now.`}
      </p>
      {notRemoved && (
        <p role="alert" className="text-destructive">
          {heldUp[notRemoved] ??
            (notRemoved === "unknown"
              ? "Could not confirm that the domain was removed. Try again."
              : notRemoved === "domain_changed"
                ? "Someone set another domain meanwhile, so nothing was removed."
                : "The domain was not removed.")}
        </p>
      )}
      {changeable && (!domain || changing || desktop) && (
        <div className="surface-card flex flex-col gap-(--space-3) rounded-xl p-(--space-4)">
          {desktop ? (
            <InBrowser title={domain ? "Change your domain" : "Use your own domain"} />
          ) : (
            <AddDomain
              {...{ place, ip, heading, failed }}
              title={domain ? "Change your domain" : "Use your own domain"}
              cancel={domain ? () => setChanging(false) : undefined}
              added={changed}
            />
          )}
        </div>
      )}
    </section>
  );
}

function Row({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <li className="flex min-h-(--item-h) items-center gap-2 py-(--space-2-5)">
      <div className="min-w-0 flex-1">
        <p className="font-medium wrap-anywhere">{title}</p>
        <p className="text-xs text-text-2">{note}</p>
      </div>
      {children}
    </li>
  );
}

/** Only a browser can find out what others reach at the domain. */
function InBrowser({ title }: { title: string }) {
  const connection = useDesktop()?.connection;
  const { failure, launch } = useLaunch();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-medium">{title}</p>
        <LaunchFailure error={failure} />
      </div>
      {connection && (
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={() => launch(() => host.openInstance(connection.id))}
        >
          Open in browser
        </Button>
      )}
    </div>
  );
}

function AddDomain({
  title,
  ip,
  place,
  heading,
  cancel,
  added,
  failed,
}: {
  title: string;
  ip: string;
  /** Has the keyboard when the control that had it is gone. */
  heading: RefObject<HTMLElement | null>;
  place: Parameters<typeof checkDomain>[0];
  cancel: (() => void) | undefined;
  added: (domain: string) => void;
  failed: (why: Problem) => void;
}) {
  const onFocus = useHeldFocus(heading);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false);
  /** The domain whose record is on screen. */
  const [domain, setDomain] = useState<string>();
  const [looking, setLooking] = useState(false);
  const [long, setLong] = useState(false);

  async function next() {
    const domain = domainIn(typed);
    setAsking(true);
    const why = domain ? await checkDomain(place, domain) : "invalid_domain";
    setAsking(false);
    if (!why) return setDomain(domain);
    failed(why);
    setError(
      why === "invalid_domain"
        ? "Enter a domain, like snowblocks.yourcompany.com."
        : (heldUp[why] ?? "Could not check this domain. Try again."),
    );
  }
  /** Ends the search, also when this goes away. */
  const stop = useRef<AbortController>(null);
  useEffect(() => () => stop.current?.abort(), []);
  // Not before they say that the record is there. A name that is asked for too early is
  // remembered as missing on the way here, for up to an hour.
  async function look(domain: string) {
    const { signal } = (stop.current = new AbortController());
    setLooking(true);
    setLong(false);
    setError(undefined);
    const late = setTimeout(() => setLong(true), 20000);
    const why = await connectDomain(place, domain, signal);
    clearTimeout(late);
    if (why === "cancelled") return;
    if (!why) return added(domain);
    failed(why);
    if (signal.aborted) return;
    setLooking(false);
    setError(
      heldUp[why] ??
        (why === "unknown"
          ? "Could not confirm that this domain is used. Try again."
          : "This domain is not used."),
    );
  }

  if (domain)
    return (
      <div className="contents" onFocus={onFocus}>
        <div>
          <h3 ref={continueHere} tabIndex={-1} className="font-medium wrap-anywhere outline-none">
            Point {domain} to your server
          </h3>
          <p className="text-text-2">Add this record at your domain provider.</p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-(--space-6) gap-y-(--space-2)">
          <Fact name="Type">A</Fact>
          <Fact name="Name" copy={recordName(domain)} />
          <Fact name="Value" copy={ip} />
        </dl>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hair pt-(--space-4)">
          {/* On a phone it has a line of its own, as long as it says something. */}
          <p
            role="status"
            className="mr-auto flex items-center gap-2 text-text-2 empty:absolute max-sm:w-full"
          >
            {looking && (
              <>
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
                {long ? "Not found yet. A new record can take a while." : "Looking for the record"}
              </>
            )}
          </p>
          <Button
            variant="ghost"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={() => {
              stop.current?.abort();
              setLooking(false);
              setError(undefined);
              setDomain(undefined);
              cancel?.();
            }}
          >
            Cancel
          </Button>
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            disabled={looking}
            focusableWhenDisabled
            onClick={() => void look(domain)}
          >
            Use this domain
          </Button>
        </div>
      </div>
    );
  return (
    <form
      className="flex flex-col gap-(--space-3)"
      onFocus={onFocus}
      onSubmit={(event) => {
        event.preventDefault();
        if (!asking) void next();
      }}
    >
      <Field
        label={title}
        error={error}
        inputMode="url"
        autoComplete="off"
        placeholder="snowblocks.yourcompany.com"
        value={typed}
        onValueChange={(value) => {
          setTyped(value);
          setError(undefined);
        }}
      />
      <div className="flex justify-end gap-2">
        {cancel && (
          <Button variant="ghost" className="max-sm:h-11" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          variant="outline"
          className="max-sm:h-11"
          disabled={asking}
          focusableWhenDisabled
        >
          Continue
        </Button>
      </div>
    </form>
  );
}

function Fact({ name, copy, children }: { name: string; copy?: string; children?: ReactNode }) {
  return (
    <>
      <dt className="text-text-2">{name}</dt>
      <dd className="flex min-h-(--ctl-sm) items-center justify-between gap-2 wrap-anywhere">
        {copy ?? children}
        {copy && <CopyButton text={copy} what={name.toLowerCase()} />}
      </dd>
    </>
  );
}
