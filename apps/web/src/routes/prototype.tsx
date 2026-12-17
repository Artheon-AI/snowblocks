// PROTOTYPE ONLY. Throwaway route for the shell prototype. It lives on the prototype/shell
// branch and is never merged. See src/prototype/README.md.
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const PrototypeApp = lazy(() => import("@/prototype/app"));

export const Route = createFileRoute("/prototype")({
  component: PrototypeRoute,
});

function PrototypeRoute() {
  return (
    <Suspense fallback={null}>
      <PrototypeApp />
    </Suspense>
  );
}
