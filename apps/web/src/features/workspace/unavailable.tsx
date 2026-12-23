import { Link } from "@tanstack/react-router";

import { continueHere } from "@/lib/focus";

export function Unavailable() {
  return (
    <div role="alert">
      <h2 ref={continueHere} tabIndex={-1} className="type-title text-lg outline-none">
        Workspace unavailable
      </h2>
      <Link to="/" className="inline-flex min-h-11 items-center underline">
        Return to this instance
      </Link>
    </div>
  );
}
