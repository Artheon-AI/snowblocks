import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { resets } from "@/lib/held-link";

export const Route = createFileRoute("/reset")({
  component: ResetRoute,
});

function ResetRoute() {
  const router = useRouter();
  // However someone leaves, the link stays behind.
  useEffect(
    () => () => {
      if (router.latestLocation.pathname !== "/reset") resets.hold(undefined);
    },
    [router],
  );
  return null;
}
