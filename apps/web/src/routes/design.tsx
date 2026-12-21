// PROTOTYPE ONLY. The design system's reference page. It lives on the prototype/shell branch
// with the shell prototype and is never merged. See DESIGN.md and src/prototype/README.md.
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const DesignPage = lazy(() => import("@/prototype/design/page"));

export const Route = createFileRoute("/design")({
  component: DesignRoute,
});

function DesignRoute() {
  return (
    <Suspense fallback={null}>
      <DesignPage />
    </Suspense>
  );
}
