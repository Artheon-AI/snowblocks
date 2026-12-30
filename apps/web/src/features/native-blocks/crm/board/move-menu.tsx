import { ArrowRight, Trash2, UserRound } from "lucide-react";
import { createContext, use } from "react";

import { MenuItem, MenuRule, menuSurface, Submenu } from "@/components/menu";
import { calledAmong, PersonPicture } from "@/components/person";
import { useSource } from "@/features/records/source";
import { Dot } from "@/features/records/value";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { offered } from "@/sync/records/columns";
import { useColumn } from "@/sync/records/use-records";

/** What somebody can do with cards of the board on which a menu opens. */
export type Changing = {
  /** This one, or with it all that are ticked. */
  cardsOf: (id: string) => string[];
  stageOf: (id: string) => string | undefined;
  move: (ids: string[], stage: string) => void;
  remove: (ids: string[]) => void;
};
/** Missing for whoever only looks. The object stays the same. */
export const Changes = createContext<Changing | undefined>(undefined);

/** What a menu of a card changes: its column, its owner, or that it is there at all. */
export function ChangeItems({ kind, id }: { kind: RecordKind; id: string }) {
  const changing = use(Changes);
  const { records, members, people } = useSource();
  const { board: by = "" } = recordKinds[kind];
  const column = useColumn(records, { kind, column: by });
  if (!changing) return null;
  const ids = changing.cardsOf(id);
  const [stage, ...others] = new Set(ids.map(changing.stageOf));
  const goals =
    column?.is.type === "choice"
      ? offered(column.is.options).filter((one) => others.length > 0 || one.id !== stage)
      : [];
  const owners = [...(members?.values() ?? [])]
    .map((person) => ({ person, name: calledAmong(people, person) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  return (
    <>
      <MenuRule />
      {goals.length > 0 && (
        <Submenu
          label="Move to"
          icon={<ArrowRight aria-hidden />}
          className={cn(menuSurface, "w-44")}
        >
          {goals.map((option) => (
            <MenuItem key={option.id} onClick={() => changing.move(ids, option.id)}>
              <span className="mx-1 flex">
                <Dot option={option} />
              </span>
              <span className="min-w-0 wrap-anywhere">{option.name}</span>
            </MenuItem>
          ))}
        </Submenu>
      )}
      {owners.length > 0 && records.cellsOf(kind).includes("owner") && (
        <Submenu label="Owner" icon={<UserRound aria-hidden />} className={cn(menuSurface, "w-48")}>
          {owners.map(({ person, name }) => (
            <MenuItem
              key={person.account_id}
              onClick={() => records.editAll(ids, { kind, column: "owner" }, person.account_id)}
            >
              <PersonPicture person={person} className="size-5 text-[0.625rem]" />
              <span className="min-w-0 wrap-anywhere">{name}</span>
            </MenuItem>
          ))}
        </Submenu>
      )}
      <MenuRule />
      <MenuItem tone="danger" onClick={() => changing.remove(ids)}>
        <Trash2 aria-hidden /> Delete
      </MenuItem>
    </>
  );
}
