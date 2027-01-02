import { Check, ExternalLink } from "lucide-react";

import { OutsideLink } from "@/components/outside";
import { PersonName, PersonPicture } from "@/components/person";
import { readMoney, sayAmount, sayMoney, totalOf } from "@/lib/amounts";
import { bareAddress, callTo, mailTo } from "@/lib/links";
import { dayFor, dayLabel, isDay, wholeDay, type Day } from "@/lib/days";
import { useToday, useTodayHere } from "@/lib/today";
import { cn } from "@/lib/utils";
import { isSeveral, ownType } from "@/sync/records/reading";
import type { Aside, FieldType, Option } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import { NameOf, RecordLink, useKind } from "./record-link";
import { RecordMark } from "./record-mark";
import { choicesIn, personIn, useSource, wordsOf } from "./source";
import { Stars } from "./stars";

export const Dot = ({
  option,
  className,
}: {
  option: Pick<Option, "colour">;
  className?: string;
}) => (
  <span
    aria-hidden
    data-c={option.colour}
    // Without a colour of its own it is as quiet as a grey word.
    className={cn(
      "size-1.5 shrink-0 rounded-full bg-[oklch(from_var(--c)_clamp(var(--mark-lo),l,var(--mark-hi))_c_h)] data-[c=slate]:bg-text-3/60",
      className,
    )}
  />
);

/** What an option of a choice can mean that says how things stand. */
const standings = ["prospect", "customer", "won", "lost"];
/**
 * Whether a choice says how things stand, such as a status or a stage. Snowblocks knows what an
 * option of it means, and each has a colour.
 */
export const isStatus = (is: FieldType) =>
  is.type === "choice" && is.options.some(({ means }) => means && standings.includes(means));
/** Whether each option has its colour in front of it: one of those, or of a choice of the team. */
export const hasDots = (is: FieldType) => isStatus(is) || (is.type === "choice" && !!ownType(is));
const looks = { late: "text-destructive", long: "text-(--yellow)" };

/** The page, the address or the number that a text leads to, if it is one. */
function targetOf(is: FieldType, text: string) {
  const { type } = is;
  if (type === "email") return mailTo(text);
  if (type === "phone") return callTo(text);
  const isPage = ["website", "domain", "profile"].includes(type) || ownType(is) === "link";
  if (!isPage) return undefined;
  const page = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return URL.canParse(page) ? page : undefined;
}
const link =
  "rounded-sm underline decoration-foreground/25 underline-offset-[3px] hover:decoration-foreground";

/** The rest of what a value says in short, for whoever points at it. */
export function hintOf(is: FieldType, text: string, { hint }: Aside = {}): string | undefined {
  if (!text) return undefined;
  if (is.type === "money") {
    const read = readMoney(text);
    return typeof read === "string" ? undefined : (hint ?? sayMoney(read)) || undefined;
  }
  if (is.type === "moment") return wholeDay(dayFor(new Date(text)));
  if (is.type === "date") return isDay(text) ? wholeDay(text) : undefined;
  return hint;
}

/** The mark of a record to which a link leads, whatever kind it is of. */
export function MarkOf({ kind, id, className }: { kind: string; id: string; className?: string }) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  return <RecordMark kind={useKind(kind, id)} {...{ name }} {...(className && { className })} />;
}

/** A day of the workspace, wherever whoever looks at it is. */
const DateWords = ({ day }: { day: Day }) => dayLabel(day, useToday(useSource().zone));
/** The day on which something was for whoever looks. */
const MomentWords = ({ at }: { at: string }) => dayLabel(dayFor(new Date(at)), useTodayHere());
/** How many days it is by now. */
function DaysWords({ is, since }: { is: FieldType; since: string }) {
  const source = useSource();
  useToday(source.zone);
  return wordsOf(source, is, since);
}

type ValueProps = {
  is: FieldType;
  text: string;
  /** An address can be followed. */
  links?: boolean;
  /** Another record can be opened. The keyboard does not stop at it in a table. */
  opens?: boolean | "press";
  /** Nothing is cut off. */
  whole?: boolean;
  /** Another record has only its name, without its mark. */
  isBare?: boolean;
  /** What the record says beside it, such as that the day has passed. */
  aside?: Aside | undefined;
  /** On a line of its own a person has their username in brackets, as in a sentence. */
  isLine?: boolean;
  /** Nobody chooses it here, such as who added the record. A person is then only a name. */
  isTold?: boolean;
};
/** What a cell says, in one line. */
export function Value({
  is,
  text,
  links = false,
  opens = links,
  whole = false,
  isBare = false,
  aside,
  isLine = false,
  isTold = false,
}: ValueProps) {
  const source = useSource();
  const line = whole ? "min-w-0 wrap-anywhere whitespace-pre-line" : "truncate";
  if (!text) return null;
  const { says, is: look } = aside ?? {};
  const hint = hintOf(is, text, aside);
  const counted = cn(line, "tabular-nums", look && looks[look]);
  if (is.type === "choice") {
    const marks = choicesIn(is, text).map((option) => (
      <span key={option.id} className="inline-flex max-w-full min-w-0 items-center gap-1.5">
        {hasDots(is) && <Dot option={option} />}
        <span className={line}>{option.name}</span>
      </span>
    ));
    if (!isSeveral(is)) return marks[0];
    return (
      <span
        title={wordsOf(source, is, text)}
        className={cn(
          "flex min-w-0 gap-x-2.5 overflow-hidden *:shrink-0",
          whole && "flex-wrap gap-y-1",
        )}
      >
        {marks}
      </span>
    );
  }
  if (is.type === "yes_no")
    return text === "true" ? (
      <Check role="img" aria-label="Yes" className="size-3.5 shrink-0 text-icon" />
    ) : null;
  if (ownType(is) === "rating") return <Stars value={Number(text)} />;
  if (is.type === "person") {
    const found = personIn(source, text);
    return (
      found && (
        <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
          {!isTold && <PersonPicture person={found.person} className="size-5 text-[0.625rem]" />}
          <PersonName
            isShort={!isTold}
            inBrackets={isLine}
            person={found.person}
            people={source.people}
          />
          {found.left && <span className="shrink-0 text-text-2">left</span>}
        </span>
      )
    );
  }
  if (is.type === "link")
    return opens ? (
      <RecordLink mark kind={is.kind} id={text} {...(opens === "press" && { tabIndex: -1 })} />
    ) : (
      <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
        {!isBare && <MarkOf kind={is.kind} id={text} className="size-4 text-[9px]" />}
        <NameOf id={text} className={line} />
      </span>
    );
  if (is.type === "money") {
    const read = readMoney(text);
    if (typeof read !== "string")
      return (
        <span title={hint} className={counted}>
          {sayAmount(totalOf(read), read.currency)}
        </span>
      );
  }
  if (is.type === "moment" || is.type === "days" || (is.type === "date" && isDay(text)))
    return (
      <span title={hint} className={counted}>
        {says ??
          (is.type === "moment" ? (
            <MomentWords at={text} />
          ) : is.type === "days" ? (
            <DaysWords is={is} since={text} />
          ) : (
            <DateWords day={text} />
          ))}
      </span>
    );
  const target = links ? targetOf(is, text) : undefined;
  const isPage = target?.startsWith("http");
  if (target)
    return (
      <span className="inline-flex max-w-full min-w-0 items-center gap-1">
        {isPage ? (
          <>
            <OutsideLink key={target} href={target} className={cn(link, line)}>
              {ownType(is) ? text : bareAddress(text)}
            </OutsideLink>
            <ExternalLink aria-hidden className="size-3 shrink-0 text-icon" />
          </>
        ) : (
          // A program for mail or calls opens, and no page.
          <OutsideLink key={target} href={target} target="_self" className={cn(link, line)}>
            {text}
          </OutsideLink>
        )}
      </span>
    );
  return (
    <span className={cn(line, is.type === "number" && "tabular-nums")}>
      {is.type === "website" || is.type === "profile"
        ? bareAddress(text)
        : wordsOf(source, is, text)}
    </span>
  );
}

/** The first of several, and how many more there are. Several choices all stand there. */
export const First = ({
  is,
  all,
  ...how
}: { is: FieldType; all: string[] } & Pick<ValueProps, "opens" | "whole">) =>
  isSeveral(is) ? (
    <Value is={is} text={all.join("\n")} {...how} />
  ) : (
    <span className="flex min-w-0 items-center gap-1.5">
      <Value is={is} text={all[0] ?? ""} {...how} />
      {all.length > 1 && (
        <span className="shrink-0 font-normal text-text-3">+{all.length - 1}</span>
      )}
    </span>
  );
