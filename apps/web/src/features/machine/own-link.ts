import { useEffect, useState } from "react";

import { useDesktop } from "@/lib/desktop";
import { setups } from "@/lib/held-link";
import { isOwn } from "@/lib/machine";

/**
 * The link for the first account of the server on this machine. The app can make one itself, so
 * nobody has to look for a code, also when they come back after the first link has expired.
 */
export function useOwnLink(wanted: boolean) {
  const desktop = useDesktop();
  const [failed, setFailed] = useState(false);
  const own = !!desktop?.connection && isOwn(desktop.connection.address);
  const link = desktop?.own.link;
  const asks = own && wanted && !failed;
  useEffect(() => {
    if (!asks || !link) return;
    let shown = true;
    link().then(
      (invitation) => {
        if (!shown) return;
        if (invitation) setups.hold(invitation);
        else setFailed(true);
      },
      () => shown && setFailed(true),
    );
    return () => {
      shown = false;
    };
  }, [asks, link]);
  return {
    /** The page waits for it, for a moment. */
    coming: asks,
    renew:
      own && link
        ? () =>
            link().then(
              (invitation) => invitation?.secret,
              () => undefined,
            )
        : undefined,
  };
}
