import { useRef } from "react";

import { managesTeam } from "@/lib/roles";
import { Invitations } from "./invitations";
import { Members } from "./members";
import type { TeamProps } from "./types";

export function TeamSettings(props: TeamProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const manages = managesTeam(props.workspace.role);
  return (
    <>
      <section aria-labelledby="team" className="flex flex-col gap-(--space-3)">
        <h2 ref={heading} id="team" tabIndex={-1} className="type-title w-fit text-lg">
          Team
        </h2>
        {manages ? (
          // Unmounting drops the list, so names don't outlive the right to see them.
          <Members {...props} focusHeading={() => heading.current} />
        ) : (
          <p className="surface-card rounded-xl p-(--space-4) text-text-2">
            Only the Owner and Admins see who is here.
          </p>
        )}
      </section>
      {manages && <Invitations {...props} />}
    </>
  );
}
