import { OutsideLink } from "@/components/outside";
import { PersonName, PersonPicture } from "@/components/person";
import { cn } from "@/lib/utils";
import type { RecordKind } from "@/lib/place";
import type { FieldType, Option } from "@/sync/records/types";
import { NameOf, RecordLink } from "./record-link";
import { personIn, useSource, wordsOf } from "./source";

export const Dot = ({ option }: { option: Option }) => (
  <span
    aria-hidden
    data-c={option.colour}
    className="size-2 shrink-0 rounded-full bg-[oklch(from_var(--c)_clamp(var(--mark-lo),l,var(--mark-hi))_c_h)]"
  />
);

/** The page that a text leads to, if it is one. */
function pageOf({ type }: FieldType, text: string) {
  if (type !== "website" && type !== "domain" && type !== "profile") return undefined;
  const page = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return URL.canParse(page) ? page : undefined;
}

/** What a cell says, in one line. */
export function Value({
  is,
  text,
  links = false,
  whole = false,
}: {
  is: FieldType;
  text: string;
  /** A web address can be followed, and so can another record. */
  links?: boolean;
  /** Nothing is cut off. */
  whole?: boolean;
}) {
  const source = useSource();
  const line = whole ? "min-w-0 wrap-anywhere whitespace-pre-line" : "truncate";
  if (!text) return null;
  if (is.type === "choice") {
    const option = is.options.find(({ id }) => id === text);
    return (
      option && (
        <span className="flex min-w-0 items-center gap-2">
          <Dot option={option} />
          <span className={line}>{option.name}</span>
        </span>
      )
    );
  }
  if (is.type === "person") {
    const found = personIn(source, text);
    return (
      found && (
        <span className="flex min-w-0 items-center gap-2">
          <PersonPicture person={found.person} className="size-5 text-[0.625rem]" />
          <PersonName person={found.person} />
          {found.left && <span className="shrink-0 text-text-2">left</span>}
        </span>
      )
    );
  }
  if (is.type === "link")
    return links ? (
      <RecordLink kind={is.kind as RecordKind} id={text} className={line} />
    ) : (
      <NameOf id={text} className={line} />
    );
  const page = links ? pageOf(is, text) : undefined;
  if (page)
    return (
      <span className={line}>
        <OutsideLink
          key={page}
          href={page}
          className="underline decoration-hair-3 underline-offset-[3px] hover:decoration-foreground"
        >
          {text}
        </OutsideLink>
      </span>
    );
  return (
    <span className={cn(line, (is.type === "number" || is.type === "date") && "tabular-nums")}>
      {wordsOf(source, is, text)}
    </span>
  );
}
