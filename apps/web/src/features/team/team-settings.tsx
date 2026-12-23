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
      <section aria-labelledby="team" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 ref={heading} id="team" tabIndex={-1} className="type-title w-fit text-lg">
            Team
          </h2>
          <p className="text-pretty text-text-2">
            The Owner and Admins manage members. Only the Owner can appoint or remove Admins.
          </p>
        </div>
        {manages ? (
          // Unmounting drops the list, so names don't outlive the right to see them.
          <Members {...props} focusHeading={() => heading.current} />
        ) : (
          <p className="surface-card rounded-xl p-4 text-text-2">
            Only the Owner and Admins can see and manage members.
          </p>
        )}
      </section>
      {manages && <Invitations {...props} />}
    </>
  );
}
