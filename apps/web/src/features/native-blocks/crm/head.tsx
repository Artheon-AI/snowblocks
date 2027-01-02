import { Menu } from "@base-ui/react/menu";
import { Bot, Copy, MoreHorizontal, Trash2 } from "lucide-react";
import type { FC } from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { useCopied } from "@/features/records/messages";
import { OpenItems } from "@/features/records/open-items";
import { Place } from "@/features/records/place";
import { RecordLink } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useShown, useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { useInstanceOrigin } from "@/lib/desktop";
import { recordPlace, type RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { cellOf } from "@/sync/records/columns";
import { useCell, useOf, useSeen } from "@/sync/records/use-records";
import type { Begins } from "./around";
import { RestItem } from "./board/move-menu";
import { isPaused, type Standing } from "./deals/days";
import { useEnding, useRest } from "./deals/use-ending";
import { recordKinds } from "./kinds";

type About = {
  kind: RecordKind;
  id: string;
  /** Where the record is open. */
  under: "page" | "peek";
  /** Closes the peek, or leads to all of its kind. */
  leave: () => void;
};

/** Who or what the record is about, and what can be done with all of it. */
export function Head({
  wide,
  begins,
  ...about
}: About & {
  /** Across the whole page, with the buttons at its end. Elsewhere they have a line of their own. */
  wide: boolean;
  /** What somebody can begin here, such as a note. Nothing for whoever only looks. */
  begins: (Pick<Begins, "name" | "key" | "icon"> & { begin: () => void })[];
}) {
  const { kind, id } = about;
  const { Under, Text } = heads[kind];
  const { records, canEdit } = useSource();
  const name = useOf(records, id, () => records.called(id));
  // The menu alone needs no line of its own.
  const isInLine = wide || !begins.length;
  const buttons = (
    <div className="flex shrink-0 items-center gap-1.5">
      {begins.map(({ name, key, icon: Icon, begin }) => (
        <Button
          key={name}
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          title={`${name}  ${key.toUpperCase()}`}
          aria-keyshortcuts={key.toUpperCase()}
          onClick={begin}
        >
          <Icon aria-hidden /> {name}
        </Button>
      ))}
      <More {...about} />
    </div>
  );
  return (
    <div className={cn("flex min-w-0 flex-col", wide ? "gap-(--space-3)" : "gap-(--space-4)")}>
      <div className={cn("flex items-start", wide ? "gap-3" : "gap-(--space-3-5)")}>
        <RecordMark
          {...{ kind, name }}
          className={cn("size-(--mark-lg) text-base", recordKinds[kind].large)}
        />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-center">
          <h2 className="type-title text-xl">
            <Place
              at={{ kind, id, column: "name" }}
              label="name"
              look="title"
              empty={name ?? "No name"}
            />
          </h2>
          <Under id={id} />
        </div>
        {isInLine && buttons}
      </div>
      {Text && <Text {...{ id, canEdit }} />}
      {!isInLine && buttons}
    </div>
  );
}

/** What the company does, in a sentence or two. */
function Description({ id, canEdit }: { id: string; canEdit: boolean }) {
  const { records } = useSource();
  const at = { kind: "company", id, column: "description" };
  const { text, state } = useCell(records, at);
  if (!text && !state && !canEdit) return null;
  return (
    <div className="max-w-prose text-pretty text-text-2">
      <Place
        {...{ at }}
        label="description"
        look="about"
        empty="Add a description"
        hint="What they do"
      />
    </div>
  );
}

/** Such as "Adviser at Berg", where Berg opens the company. */
function WhatTheyDo({ id }: { id: string }) {
  const { records } = useSource();
  const at = { kind: "contact", id, column: "companies" };
  const company = useShown(records.column(at)!.is, useCell(records, at).text);
  const title = useCell(records, { ...at, column: cellOf.part("companies.job_title") }).text;
  if (!company) return null;
  return (
    <p className="text-pretty wrap-anywhere text-text-2">
      {title && `${title} at `}
      <RecordLink kind="company" id={company} className="text-foreground" />
    </p>
  );
}
function Domain({ id }: { id: string }) {
  const { records } = useSource();
  const { text } = useCell(records, { kind: "company", id, column: "domains" });
  return <p className="truncate text-text-2">{text || "Company"}</p>;
}
/** The company. Without one the name says all that there is. */
function WithWhom({ id }: { id: string }) {
  const { records } = useSource();
  const at = { kind: "deal", id, column: "company" };
  const company = useShown(records.column(at)!.is, useCell(records, at).text);
  if (!company) return null;
  return (
    <p className="truncate text-text-2">
      <RecordLink kind="company" id={company} className="text-foreground" />
    </p>
  );
}

/** Only an open deal can rest. */
function RestOfDeal({ id }: { id: string }) {
  const { records, zone } = useSource();
  const ending = useEnding();
  const rest = useRest();
  const seen = useSeen(records, id) as Standing | undefined;
  const today = useToday(zone);
  if (!ending || records.barred({ kind: "deal", id, column: "paused_until" })) return null;
  return (
    <RestItem
      isPaused={isPaused(seen, today)}
      pause={() => ending.pause(id)}
      resume={() => void rest(id, "")}
    />
  );
}

/** What stands under the name of a record, and below all of the head. */
const heads: Record<
  RecordKind,
  {
    Under: FC<{ id: string }>;
    Text?: FC<{ id: string; canEdit: boolean }>;
    /** What its menu changes. */
    Changes?: FC<{ id: string }>;
  }
> = {
  company: { Under: Domain, Text: Description },
  contact: { Under: WhatTheyDo },
  deal: { Under: WithWhom, Changes: RestOfDeal },
};

function More({ kind, id, under, leave }: About) {
  const { records, canEdit } = useSource();
  const { Changes } = heads[kind];
  const copied = useCopied();
  const page = `${useInstanceOrigin()}${window.location.pathname}?page=${recordPlace(kind, id)}`;
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="More"
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <MoreHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "w-52 outline-none")}>
            <OpenItems {...{ kind, id }} isOpenAs={under} />
            <MenuRule />
            <MenuItem onClick={() => copied(page, "Link copied")}>
              <Copy aria-hidden /> Copy link
            </MenuItem>
            <MenuItem
              onClick={() =>
                // The tools of an agent and the command line find a record by this.
                copied(
                  `Snowblocks ${kind} ${records.called(id) ?? ""}, ID ${id}`,
                  "Reference copied",
                )
              }
            >
              <Bot aria-hidden /> Copy for your agent
            </MenuItem>
            {canEdit && Changes && <Changes id={id} />}
            {canEdit && (
              <>
                <MenuRule />
                <MenuItem
                  tone="danger"
                  onClick={() => {
                    records.delete({ kind, id });
                    leave();
                  }}
                >
                  <Trash2 aria-hidden /> Delete
                </MenuItem>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
