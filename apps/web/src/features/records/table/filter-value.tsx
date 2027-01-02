import { useId, useState } from "react";

import { PickMany } from "@/features/records/picker";
import { starsOf } from "@/features/records/stars";
import { offered, present } from "@/sync/records/columns";
import { ownType } from "@/sync/records/reading";
import type { Column, FieldType } from "@/sync/records/types";
import {
  amountFrom,
  asksAbout,
  canBeEmpty,
  isBlank,
  LONGEST,
  MOST_VALUES,
  newFilter,
  starsFor,
  whyNot,
  type Filter,
  type Operator,
} from "./condition";
import { Days, EmptyFoot, type Empty } from "./filter-days";

type Asked = {
  column: Column;
  operators: Operator[];
  filter: Filter;
  /** Something else, with which they can go on. The list follows with every change. */
  change: (filter: Filter) => void;
  /** They have what they want, or what it is already. */
  done: (filter?: Filter) => void;
};

const no: string[] = [];

/** Asks for the value of a condition, and for nothing else. */
export function FilterValue(asked: Asked) {
  const { column, operators, filter, change, done } = asked;
  const { is, value, orEmpty } = filter;
  const isEmpty = is === "empty";
  const start = { ...newFilter(column, operators), id: filter.id };
  const takes = canBeEmpty(column) && operators.includes("empty") && is !== "is_not";
  const isAlone = isEmpty || isBlank(filter);
  const empty: Empty | undefined = takes
    ? {
        name: isAlone ? "Empty" : "Or empty",
        isOn: isEmpty || !!orEmpty,
        toggle() {
          if (isEmpty) change(start);
          else if (isAlone) done({ ...filter, is: "empty", value: "", orEmpty: false });
          else change({ ...filter, orEmpty: !orEmpty });
        },
      }
    : undefined;
  if (column.is.type === "yes_no")
    return (
      <OneOf
        label={column.label}
        choices={[
          ["true", "Yes"],
          ["false", "No"],
        ]}
        now={String(value)}
        choose={(next) => done({ ...filter, value: next === "true" })}
      />
    );
  if (ownType(column.is) === "rating") {
    const way = isEmpty ? start.is : is;
    return (
      <OneOf
        key={way}
        label={column.label}
        choices={starsFor(way).map((count) => [String(count), starsOf(count)])}
        now={String(value)}
        choose={(next) => done({ ...filter, is: way, value: next })}
      />
    );
  }
  const about = asksAbout(operators);
  if (about === "days") return <Days {...{ column, operators, filter, empty, done }} />;
  if (about !== "chosen") return <Typed {...asked} {...{ start, empty }} />;
  const chosen = Array.isArray(value) ? value : no;
  return (
    <PickMany
      label={column.label}
      // A condition that was chosen stays, also once the team removed what it asks for.
      is={
        column.is.type === "choice"
          ? {
              ...column.is,
              options: offered(
                column.is.options,
                // Records can still have one that is on its way out.
                ...present(column.is.options).map(({ id }) => id),
                ...chosen,
              ),
            }
          : column.is
      }
      value={chosen}
      most={MOST_VALUES}
      empty={empty?.isOn}
      pick={(chosen, withEmpty) =>
        change(
          withEmpty && !chosen.length
            ? { ...filter, is: "empty", value: "", orEmpty: false }
            : { ...filter, is: isEmpty ? "is" : is, value: chosen, orEmpty: withEmpty },
        )
      }
    />
  );
}

/** One of a few answers. A press is the whole choice. */
function OneOf({
  label,
  choices,
  now,
  choose,
}: {
  label: string;
  choices: [id: string, name: string][];
  now: string;
  choose: (id: string) => void;
}) {
  const [is] = useState<FieldType>(() => ({
    type: "choice",
    options: choices.map(([id, name]) => ({ id, name, colour: "slate" })),
  }));
  const value = choices.some(([id]) => id === now) ? [now] : no;
  return (
    <PickMany
      {...{ is, label, value }}
      most={choices.length}
      pick={(all) => choose(all.find((id) => id !== now) ?? now)}
    />
  );
}

/** A text or a number. */
function Typed({
  column: { is: type, label },
  operators,
  filter,
  start,
  empty,
  change,
  done,
}: Asked & { start: Filter; empty: Empty | undefined }) {
  const isNumber = asksAbout(operators) === "amount";
  const [text, setText] = useState(String(filter.value));
  const id = useId();
  const isRead = (typed: string) => !isNumber || amountFrom(type, typed) !== undefined;
  const why = isNumber ? whyNot(type, text) : undefined;
  return (
    <>
      <div className="p-1">
        <input
          autoFocus
          aria-label={label}
          aria-invalid={!!why}
          aria-describedby={why && id}
          inputMode={isNumber ? "decimal" : "text"}
          autoComplete="off"
          spellCheck={false}
          maxLength={LONGEST}
          value={text}
          placeholder={isNumber ? "0" : "Text"}
          onFocus={(event) => event.currentTarget.select()}
          onChange={({ target }) => {
            setText(target.value);
            const { is } = filter.is === "empty" ? start : filter;
            change({ ...filter, is, value: isRead(target.value) ? target.value : "" });
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || why) return;
            event.preventDefault();
            done();
          }}
          className="surface-field h-(--ctl) w-full min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:h-11 max-sm:text-base"
        />
        {why && (
          <p {...{ id }} role="alert" className="px-1 pt-1.5 text-xs text-destructive">
            {why}
          </p>
        )}
      </div>
      {empty && <EmptyFoot {...empty} />}
    </>
  );
}
