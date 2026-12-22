import { useRef, useState, type ComponentProps, type MouseEvent } from "react";

import { desktopPlatform, host } from "@/lib/desktop";

/** Opens the system browser and remembers whether the latest attempt failed. */
export function useLaunch() {
  const latest = useRef(0);
  const [failed, setFailed] = useState(false);
  async function launch(open: () => Promise<void>) {
    const own = ++latest.current;
    setFailed(false);
    try {
      await open();
    } catch {
      if (own === latest.current) setFailed(true);
    }
  }
  return { failed, launch: (open: () => Promise<void>) => void launch(open) };
}

export function LaunchFailure() {
  return (
    <span role="alert" className="block text-pretty text-destructive">
      Could not open your browser. Check your default browser, then try again.
    </span>
  );
}

/**
 * A link that leaves Snowblocks. On desktop the host opens it, so that it can
 * say when nothing opened. Give it a key if its address can change.
 */
export function OutsideLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const { failed, launch } = useLaunch();
  function follow(event: MouseEvent) {
    if (!desktopPlatform() || event.button > 1) return;
    event.preventDefault();
    launch(() => host.openPage(href));
  }
  return (
    <>
      <a
        {...props}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={follow}
        onAuxClick={follow}
      />
      {failed && <LaunchFailure />}
    </>
  );
}
