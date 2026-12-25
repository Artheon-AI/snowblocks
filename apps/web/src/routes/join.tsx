import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { invitations } from "@/lib/held-link";

export const Route = createFileRoute("/join")({
  component: JoinRoute,
});

function JoinRoute() {
  const router = useRouter();
  // However someone leaves, by joining, by a link or with Back, the invitation stays behind.
  useEffect(
    () => () => {
      if (router.latestLocation.pathname !== "/join") invitations.hold(undefined);
    },
    [router],
  );
  return null;
}
