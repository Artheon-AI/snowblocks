import type { components } from "@snowblocks/api-client";
import type { RefObject } from "react";

import { CopyLink } from "@/components/copy-link";
import { withArticle } from "@/lib/roles";

type Invitation = components["schemas"]["Invitation"];

export function NewLink({
  invitation: { role },
  copyButton,
  ...props
}: {
  invitation: Invitation;
  link: string;
  /** What gets the keyboard first. */
  copyButton: RefObject<HTMLButtonElement | null>;
  leave: () => void;
  done: () => void;
}) {
  return (
    <CopyLink
      {...props}
      first={copyButton}
      label={`New link for ${withArticle(role)}`}
      hint="Copy it now. It isn’t shown again after you close this."
      copied="Copied. Send it to the person you’re inviting."
    />
  );
}
