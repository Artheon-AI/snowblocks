import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { setups } from "@/lib/held-link";

export const Route = createFileRoute("/setup")({
  component: SetupRoute,
});

function SetupRoute() {
  const router = useRouter();
  // However someone leaves, the link stays behind.
  useEffect(
    () => () => {
      if (router.latestLocation.pathname !== "/setup") setups.hold(undefined);
    },
    [router],
  );
  return null;
}
