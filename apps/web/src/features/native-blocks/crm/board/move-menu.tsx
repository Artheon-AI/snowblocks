import {
  ArrowRight,
  CircleCheck,
  CircleX,
  ListPlus,
  Pause,
  Play,
  Trash2,
  UserRound,
} from "lucide-react";
import { createContext, use } from "react";

import { MenuItem, MenuRule, menuSurface, Submenu } from "@/components/menu";
import { calledAmong, PersonPicture } from "@/components/person";
import { useSource } from "@/features/records/source";
import { Dot } from "@/features/records/value";
import { useCrm } from "@/features/native-blocks/crm/around";
import { isPaused } from "@/features/native-blocks/crm/deals/days";
import { dealOf } from "@/features/native-blocks/crm/deals/ending";
import { useEnding, useRest } from "@/features/native-blocks/crm/deals/use-ending";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { useStep } from "@/features/native-blocks/crm/tasks/use-step";
import type { RecordKind } from "@/lib/place";
import { useToday } from "@/lib/today";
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

/** Lets a deal rest, or go on. */
export const RestItem = ({
  isPaused,
  pause,
  resume,
}: {
  isPaused: boolean;
  pause: () => void;
  resume: () => void;
}) =>
  isPaused ? (
    <MenuItem onClick={resume}>
      <Play aria-hidden /> Resume
    </MenuItem>
  ) : (
    <MenuItem onClick={pause}>
      <Pause aria-hidden /> Pause
    </MenuItem>
  );

/** Opens the line with the next step on the card. The menu hands it the keyboard. */
function StepItem({ id }: { id: string }) {
  const { steps } = useCrm();
  const { step, canSay } = useStep(id);
  if (!canSay || step?.isNew || step?.isDone) return null;
  return (
    <MenuItem onClick={() => steps.open({ deal: id, ...(step && { task: step.id }) })}>
      <ListPlus aria-hidden /> {step ? "Change the next step" : "Add the next step"}
    </MenuItem>
  );
}

/** What a menu of a card changes: its column, its owner, or that it is there at all. */
export function ChangeItems({ kind, id }: { kind: RecordKind; id: string }) {
  const changing = use(Changes);
  const { records, members, people, zone } = useSource();
  const ending = useEnding();
  const rest = useRest();
  const { board: by = "" } = recordKinds[kind];
  const column = useColumn(records, { kind, column: by });
  const today = useToday(zone);
  if (!changing) return null;
  const ids = changing.cardsOf(id);
  const [stage, ...others] = new Set(ids.map(changing.stageOf));
  const options = column?.is.type === "choice" ? offered(column.is.options) : [];
  const goals = options.filter((one) => !one.means && (others.length > 0 || one.id !== stage));
  const ends = options.filter(({ means }) => means);
  /** All of them are open, and none that has ended can end or rest. */
  const isOpen = ids.every((one) => !ends.some((end) => end.id === changing.stageOf(one)));
  const owners = [...(members?.values() ?? [])]
    .map((person) => ({ person, name: calledAmong(people, person) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  return (
    <>
      <MenuRule />
      {isOpen && ids.length === 1 && <StepItem {...{ id }} />}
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
      {isOpen && ids.length === 1 && ending && (
        <RestItem
          isPaused={isPaused(dealOf(records, id), today)}
          pause={() => ending.pause(id)}
          resume={() => void rest(id, "")}
        />
      )}
      <MenuRule />
      {isOpen && ends.length > 0 && (
        <>
          {ends.map((end) => (
            <MenuItem key={end.id} onClick={() => changing.move(ids, end.id)}>
              {end.means === "won" ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
              <span className="min-w-0 wrap-anywhere">{end.name}</span>
            </MenuItem>
          ))}
          <MenuRule />
        </>
      )}
      <MenuItem tone="danger" onClick={() => changing.remove(ids)}>
        <Trash2 aria-hidden /> Delete
      </MenuItem>
    </>
  );
}
