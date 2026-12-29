import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { RecordMark } from "@/features/records/record-mark";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { SimilarRecord } from "@/sync/records/types";

const same: Record<SimilarRecord["because"][number], string> = {
  email: "Same email address",
  profile: "Same profile",
  domain: "Same website",
  name: "Same name",
  phone: "Same phone number",
};
/** Two records cannot both have one of these. One in the trash keeps none for itself. */
export const isSame = ({ because, trashed_at }: SimilarRecord) =>
  !trashed_at && because.some((one) => one === "email" || one === "profile" || one === "domain");

/** Whether it is that one, as far as anybody can know. */
export const isHereAs = (twin: SimilarRecord) =>
  twin.trashed_at ? "Is in the trash" : isSame(twin) ? "Already here" : "Might be the same";

/**
 * The line under the first field of a window: what the record will be, or the one that is there
 * already. It keeps its place while it is empty, so that nothing jumps.
 */
export function Preview({
  kind,
  name,
  text,
  children,
}: {
  kind: RecordKind;
  /** Nothing to show without it. */
  name: string | undefined;
  text: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        "-mt-(--space-2) flex min-h-(--item-h) items-center gap-2.5 rounded-lg py-1.5",
        name && "bg-(--wash) px-(--space-3)",
      )}
    >
      {name && (
        <>
          <RecordMark {...{ kind, name }} className="size-7 text-xs" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{name}</span>
            <span className="text-text-2 max-sm:line-clamp-2 sm:truncate">{text}</span>
          </span>
          {children}
        </>
      )}
    </div>
  );
}

export function TwinPreview({
  twin,
  isLate,
  open,
  bringBack,
}: {
  twin: SimilarRecord;
  /** It is about what they typed before, and stays only so that nothing jumps. */
  isLate: boolean;
  open: () => void;
  /** Take it out of the trash instead of adding another one. */
  bringBack: () => void;
}) {
  const name = twin.name || "No name";
  const [act, does] = twin.trashed_at ? ["Bring back", bringBack] : ["Open", open];
  return (
    <Preview
      kind={twin.kind as RecordKind}
      name={name}
      text={`${isHereAs(twin)}. ${same[twin.because[0]!]}`}
    >
      <Button
        variant="outline"
        size="sm"
        className="max-sm:h-11"
        aria-label={`${act} ${name}`}
        disabled={isLate}
        focusableWhenDisabled
        onClick={does}
      >
        {act}
      </Button>
    </Preview>
  );
}
