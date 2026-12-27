// PROTOTYPE ONLY. The marks of the CRM: a company's logo, a contact, a deal, a status, whoever did
// something, and a record as a link. Every page and window draws them from here.
import { Bot, ChevronDown, FileInput, Handshake, Mail, Workflow } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { KNOWN_BLOCKS, PEOPLE } from "../../data";
import { openRecord } from "../../nav";
import { ActorAvatar, BlockIcon } from "../../shared/identity";
import {
  recordIn,
  stageOf,
  useCrm,
  type Data,
  type Option,
  type Rec,
  type Tone,
  type Who,
} from "./model";

// ---------------------------------------------------------------- colour

const DOT: Record<Tone, string> = {
  blue: "bg-mark-blue",
  amber: "bg-mark-amber",
  green: "bg-mark-green",
  red: "bg-mark-red",
  violet: "bg-(--p-violet)",
  teal: "bg-(--p-teal)",
  slate: "bg-text-3/60",
};

export function Dot({
  tone = "slate",
  className,
}: {
  tone?: Tone | undefined;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[tone], className)} />
  );
}

/** A status, a stage or a choice: a dot and plain words. */
export function OptionMark({ option, className }: { option: Option; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      {option.tone && <Dot tone={option.tone} />}
      <span className="truncate">{option.name}</span>
    </span>
  );
}

// ---------------------------------------------------------------- companies

const PAINTS = ["red", "orange", "amber", "green", "teal", "blue", "violet", "pink", "slate"];
/** Plain shapes on a 24 grid, so that made-up companies have made-up logos. */
const SHAPES: ReactNode[] = [
  <path key="0" d="M4 4h7v16H4zM13 9h7v11h-7z" />,
  <path key="1" d="M4 4a16 16 0 0 1 16 16H4z" />,
  <path
    key="2"
    d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 5.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7"
  />,
  <path key="3" d="M12 3l9 7v4l-9-7-9 7v-4zM12 11l9 7v4l-9-7-9 7v-4z" />,
  <path
    key="4"
    d="M4 4h7v7H4zM13 13h7v7h-7zM4 13h7v7H4zM16.500 4a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7"
  />,
  <path key="5" d="M4 12a8 8 0 0 1 8-8v16a8 8 0 0 1-8-8M14 4h6v7h-6zM14 13h6v7h-6z" />,
  <path key="6" d="M12 2l10 10-10 10zM10 5.500V18.500L3.500 12z" />,
  <path
    key="7"
    d="M3 7q4.500-5 9 0t9 0v4q-4.500 5-9 0t-9 0zM3 15q4.500-5 9 0t9 0v4q-4.500 5-9 0t-9 0z"
  />,
  <path key="8" d="M12 3l9 16H3z" />,
  <path key="9" d="M12 2l8.700 5v10L12 22l-8.700-5V7zM12 8l-3.500 2v4l3.500 2 3.500-2v-4z" />,
];

const hash = (text: string) => {
  let sum = 7;
  for (const letter of text) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return sum;
};

const BOX = {
  xs: "size-4 rounded-(--r-xs) text-[9px]",
  sm: "size-5 rounded-(--r-sm) text-[10px]",
  md: "size-7 rounded-md text-xs",
  lg: "size-(--mark-lg) rounded-xl text-base",
};
export type MarkSize = keyof typeof BOX;

/** A company's logo, which comes with its website. Without one it is its first letter. */
export function CompanyMark({ rec, size = "sm" }: { rec: Rec; size?: MarkSize }) {
  if (!rec.values.domain)
    return (
      <span
        aria-hidden
        className={cn("swatch grid shrink-0 place-items-center font-semibold", BOX[size])}
      >
        {Array.from(rec.name)[0]?.toUpperCase()}
      </span>
    );
  // One that was just made takes its logo from its website, so it is the same before and after.
  const seed = hash(/:draft-|-\d+$/.test(rec.ref) ? String(rec.values.domain) : rec.ref);
  return (
    <span aria-hidden className={cn("plate grid shrink-0 place-items-center", BOX[size])}>
      <svg
        viewBox="0 0 24 24"
        fillRule="evenodd"
        className="size-[62%]"
        style={{ fill: `var(--p-${PAINTS[seed % PAINTS.length] ?? "slate"})` }}
      >
        {SHAPES[Math.floor(seed / 7) % SHAPES.length]}
      </svg>
    </span>
  );
}

export function RecordMark({ rec, size = "sm" }: { rec: Rec; size?: MarkSize }) {
  if (rec.kind === "company") return <CompanyMark rec={rec} size={size} />;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center font-medium",
        BOX[size],
        rec.kind === "person"
          ? "rounded-full bg-wash-press text-foreground uppercase"
          : "border border-hair-2 bg-card text-icon [&_svg]:size-[58%]",
      )}
    >
      {rec.kind === "person" ? Array.from(rec.name)[0] : <Handshake />}
    </span>
  );
}

// ---------------------------------------------------------------- links

/** A record by its name, which opens it the way the person opens records. */
export function RecordLink({
  to,
  mark = true,
  plain = false,
  className,
}: {
  to: string;
  mark?: boolean;
  /** Only its mark and name, inside something that is pressed for another reason. */
  plain?: boolean;
  className?: string;
}) {
  const data = useCrm();
  const rec = recordIn(data, to);
  if (!rec) return null;
  if (plain)
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
        {mark && <RecordMark rec={rec} size="xs" />}
        <span className="truncate">{rec.name}</span>
      </span>
    );
  return (
    <button
      type="button"
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        openRecord(rec.ref, { newTab: event.metaKey || event.ctrlKey });
      }}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-sm text-left outline-none hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px] focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {mark && <RecordMark rec={rec} size="xs" />}
      <span className="truncate">{rec.name}</span>
    </button>
  );
}

// ---------------------------------------------------------------- who did it

export const memberName = (id: unknown): string =>
  PEOPLE.find((person) => person.id === id)?.name ?? "";
export const firstName = (id: unknown): string => memberName(id).split(" ")[0] ?? "";

export function MemberMark({ id, size = "sm" }: { id: string; size?: "sm" | "md" }) {
  return <ActorAvatar who={{ type: "person", name: memberName(id) || "?" }} size={size} />;
}

export const whoName = (who: Who): string =>
  who.type === "import" ? `Import of ${who.name}` : who.name;

/** A person's letter, or the sign of an agent, an automation, an import or a block. */
export function Actor({ who, size = "sm" }: { who: Who; size?: "sm" | "md" }) {
  if (who.type === "person")
    return <ActorAvatar who={{ type: "person", name: who.name }} size={size} />;
  const block = who.block ? KNOWN_BLOCKS.find((entry) => entry.id === who.block) : undefined;
  const Icon =
    who.type === "agent"
      ? Bot
      : who.type === "import"
        ? FileInput
        : who.type === "mailbox"
          ? Mail
          : Workflow;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full border border-hair-2 bg-card text-icon",
        size === "sm" ? "size-5 [&_svg]:size-3" : "size-7 [&_svg]:size-3.5",
      )}
    >
      {block ? <BlockIcon block={block} className="size-3!" /> : <Icon />}
    </span>
  );
}

export const stageMark = (data: Data, rec: Rec): Option | undefined =>
  stageOf(data, rec.values.stage);

/** At the end of a button that opens a choice. */
export const SelectChevron = () => (
  <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
);
