import { Building2, Plus, Users } from "lucide-react";
import type { ReactNode } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import type { RecordKind } from "@/lib/place";
import { recordKinds } from "./kinds";

/** What stands there while there are none. */
const nothing: Record<RecordKind, { icon: ReactNode; text: string }> = {
  contact: {
    icon: <Users aria-hidden />,
    text: "Contacts are the people you talk to, with or without a company.",
  },
  company: { icon: <Building2 aria-hidden />, text: "Add one by its name or its website." },
};

/** A page with nothing on it yet: what belongs here, and the way to start. */
export function Nothing({ kind, add }: { kind: RecordKind; add: (() => void) | undefined }) {
  const { one, many } = recordKinds[kind];
  const { icon, text } = nothing[kind];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-balance">
      <div className="flex max-w-sm flex-col items-center gap-2">
        <span className="mb-2 grid size-8 place-items-center rounded-lg border border-hair-2 text-foreground [&_svg]:size-4">
          {icon}
        </span>
        <h2 className="text-sm font-semibold">
          {add ? `No ${many.toLowerCase()} yet` : "Nobody here yet"}
        </h2>
        <p className="text-sm/relaxed text-text-2">
          {add ? text : "Companies and contacts appear here once your team adds them."}
        </p>
      </div>
      {add && (
        <Button className="max-sm:h-11" onClick={add}>
          <Plus aria-hidden /> New {one.toLowerCase()}
        </Button>
      )}
    </div>
  );
}

export function Failed({ many, retry }: { many: string; retry: () => void }) {
  return (
    <Centred role="alert">
      <h2 className="type-title text-lg">Could not load the {many.toLowerCase()}</h2>
      <Button variant="outline" className="max-sm:h-11" onClick={retry}>
        Retry
      </Button>
    </Centred>
  );
}

/** Grey bars, but only for an answer that takes a while. */
export function Loading({ many }: { many: string }) {
  return (
    <div
      role="status"
      className="min-h-0 flex-1 animate-in overflow-hidden duration-0 fade-in fill-mode-backwards delay-150"
    >
      <span className="sr-only">Loading {many.toLowerCase()}…</span>
      {Array.from({ length: 12 }, (_, at) => (
        <span
          key={at}
          aria-hidden
          className="flex h-(--line-h) items-center gap-8 border-b border-hair px-(--space-4) max-sm:h-16"
        >
          <span className="skeleton h-3 w-40 rounded-xs" />
          <span className="skeleton h-3 w-24 rounded-xs" />
          <span className="skeleton h-3 w-32 rounded-xs max-sm:hidden" />
        </span>
      ))}
    </div>
  );
}
