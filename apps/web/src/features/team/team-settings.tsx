import { useRef } from "react";

import { managesTeam } from "@/lib/roles";
import { Invitations } from "./invitations";
import { Members } from "./members";
import type { TeamProps } from "./types";

export function TeamSettings(props: TeamProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <section aria-labelledby="team" className="flex flex-col gap-(--space-3)">
        <h2 ref={heading} id="team" tabIndex={-1} className="type-title w-fit text-lg">
          Team
        </h2>
        <Members {...props} focusHeading={() => heading.current} />
      </section>
      {managesTeam(props.workspace.role) && <Invitations {...props} />}
    </>
  );
}
