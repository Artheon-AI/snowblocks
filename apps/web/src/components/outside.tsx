import { useRef, useState, type ComponentProps, type MouseEvent } from "react";

import { describeConnection, desktopPlatform, host } from "@/lib/desktop";

/** Opens the system browser and remembers why the latest attempt failed. */
export function useLaunch() {
  const latest = useRef(0);
  const [failure, setFailure] = useState<unknown>();
  async function launch(open: () => Promise<void>) {
    const own = ++latest.current;
    setFailure(undefined);
    try {
      await open();
    } catch (error) {
      if (own === latest.current) setFailure(error);
    }
  }
  return { failure, launch: (open: () => Promise<void>) => void launch(open) };
}

/** What the host refused or could not do, for the person who asked. */
export function describeLaunch(error: unknown) {
  switch (error) {
    case "browser":
      return "Could not open your browser. Check your default browser, then try again.";
    case "blocked":
      return "Snowblocks can’t open this address.";
    case "client_too_old":
    case "server_too_old":
    case "moved":
      return describeConnection(error);
    default:
      return "Could not reach the instance. Check that it is running, then try again.";
  }
}

export function LaunchFailure({ error }: { error: unknown }) {
  return (
    error !== undefined && (
      <span role="alert" className="block text-pretty text-destructive">
        {describeLaunch(error)}
      </span>
    )
  );
}

/** The same way for a link that is no element of its own, such as in a text that somebody writes. */
export function useWayOut() {
  const { failure, launch } = useLaunch();
  function goOut(href: string) {
    if (desktopPlatform()) launch(() => host.openPage(href));
    else window.open(href, "_blank", "noopener,noreferrer");
  }
  return { failure, goOut };
}

/**
 * A link that leaves Snowblocks. On desktop the host opens it, so that it can
 * say when nothing opened. Give it a key if its address can change. Without an
 * address it goes nowhere, and stays in place for whoever is on it.
 */
export function OutsideLink({
  href,
  target = "_blank",
  ...props
}: ComponentProps<"a"> & { href: string | undefined }) {
  const { failure, launch } = useLaunch();
  function follow(event: MouseEvent) {
    if (!href || !desktopPlatform() || event.button > 1) return;
    event.preventDefault();
    launch(() => host.openPage(href));
  }
  return (
    <>
      <a
        {...props}
        {...(href ? { href } : { role: "link", tabIndex: 0, "aria-disabled": true })}
        target={target}
        rel="noopener noreferrer"
        onClick={follow}
        onAuxClick={follow}
      />
      <LaunchFailure error={failure} />
    </>
  );
}
