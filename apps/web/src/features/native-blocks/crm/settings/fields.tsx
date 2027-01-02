import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal, Plus } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { Segmented } from "@/components/segmented";
import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { DeleteField } from "@/features/records/fields/delete-field";
import { FieldForm, FieldPopover, mayClose } from "@/features/records/fields/field-form";
import { typeNameOf } from "@/features/records/fields/type-name";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { FieldIcon } from "@/features/records/table/field-list";
import { useUndoKeyIn } from "@/features/records/use-keys";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { ownType } from "@/sync/records/reading";
import type { Field } from "@/sync/records/types";
import { useFields, useFilled } from "@/sync/records/use-records";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { Locked } from "./pipeline";

const order: RecordKind[] = ["company", "contact", "deal"];

/** What the records of each kind can say: the fields of the team, and those that are always there. */
export function FieldsSettings({ locked }: { locked: boolean }) {
  const { records } = useSource();
  const [kind, setKind] = useState<RecordKind>("company");
  const { fields, failed } = useFields(records, kind);
  const box = useRef<HTMLDivElement>(null);
  const undo = useUndoLast();
  useUndoKeyIn(box, locked ? undefined : undo);
  const { many } = recordKinds[kind];
  const several = many.toLowerCase();
  /** The field that they change or delete. It can go meanwhile, and what they do stays. */
  const [acting, act] = useState<Acting>();
  const there = (fields ?? []).filter((field) => ownType(field));
  const isOnlyHere =
    acting?.does === "edit" && !!fields && !there.some(({ id }) => id === acting.field.id);
  const own = isOnlyHere ? [...there, acting.field] : there;
  const cells = records.cellsOf(kind).flatMap((name) => {
    const column = records.column({ kind, column: name });
    return column && !ownType(column.is) && !column.via ? [{ name, ...column }] : [];
  });
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-(--space-7) outline-none">
      {locked && <Locked />}
      <Segmented
        name="fields-of"
        label="Fields of"
        options={order.map((one) => [one, recordKinds[one].many])}
        now={kind}
        set={(next) => {
          act(undefined);
          setKind(next);
        }}
      />
      {!fields ? (
        failed ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-text-2">Could not load the fields.</p>
            <Button
              variant="outline"
              className="max-sm:h-11"
              onClick={() => void records.learn(kind)}
            >
              Retry
            </Button>
          </div>
        ) : (
          <p role="status" className="text-text-3">
            Loading…
          </p>
        )
      ) : (
        <>
          <Section title="Your own fields" action={!locked && <NewField key={kind} kind={kind} />}>
            {own.length ? (
              <OwnFields key={kind} {...{ kind, locked, acting, act }} fields={own} />
            ) : (
              <p className="py-(--space-4) text-text-2">{many} have no fields of your own yet.</p>
            )}
          </Section>
          {acting?.does === "delete" && (
            <DeleteField
              {...{ kind }}
              field={acting.field}
              close={() => act(undefined)}
              finalFocus={() =>
                box.current?.querySelector<HTMLElement>(
                  `[data-field="${CSS.escape(acting.field.id ?? "")}"]`,
                ) ?? box.current
              }
            />
          )}
          <Section title="Built-in fields">
            <ul aria-label={`Fields of ${several}`} className="divide-y divide-hair">
              {cells.map(({ name, label, ...column }) => (
                <li key={name} className="flex min-h-(--line-h) items-center gap-(--space-2-5)">
                  <FieldIcon is={column.is} of={column.of} />
                  <span className="min-w-0 flex-1 truncate">
                    {name === "name" ? "Name" : label}
                  </span>
                  <span className="shrink-0 text-text-2">{typeNameOf(column)}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  /** Stands beside the heading. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <div className={cn("flex items-center justify-between gap-3", action && "min-h-(--ctl)")}>
        <h2 id={id} className="type-title text-lg">
          {title}
        </h2>
        {action}
      </div>
      <div className="surface-card rounded-xl px-(--space-4)">{children}</div>
    </section>
  );
}

function NewField({ kind }: { kind: RecordKind }) {
  const [isOpen, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Popover open={isOpen} onOpenChange={(open, how) => (open || mayClose(how)) && setOpen(open)}>
      <PopoverTrigger
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:h-11")}
      >
        <Plus aria-hidden /> New field
      </PopoverTrigger>
      <FieldPopover align="end" {...{ kind }} done={close} cancel={close} />
    </Popover>
  );
}

type Acting = { does: "edit" | "delete"; field: Field };

function OwnFields({
  kind,
  fields,
  locked,
  acting,
  act,
}: {
  kind: RecordKind;
  /** With the one that they change, also once somebody else deleted it. */
  fields: Field[];
  locked: boolean;
  acting: Acting | undefined;
  act: (on: Acting | undefined) => void;
}) {
  const { records } = useSource();
  const { counted } = useFilled(records, kind);
  return (
    <ul
      aria-label={`Your own fields of ${recordKinds[kind].many.toLowerCase()}`}
      className="divide-y divide-hair"
    >
      {fields.map((field) => (
        <OwnField
          key={field.field}
          {...{ kind, field, locked, act }}
          isEditing={acting?.does === "edit" && acting.field.id === field.id}
          filled={counted?.filled[field.field]}
          of={counted?.records}
        />
      ))}
    </ul>
  );
}

function OwnField({
  kind,
  field,
  locked,
  filled,
  of,
  isEditing,
  act,
}: {
  kind: RecordKind;
  field: Field;
  locked: boolean;
  /** On so many records it says something. Missing until somebody knows. */
  filled: number | undefined;
  /** There are so many records. */
  of: number | undefined;
  isEditing: boolean;
  act: (on: Acting | undefined) => void;
}) {
  const more = useRef<HTMLButtonElement>(null);
  /** What they chose has the keyboard then. */
  const hasChosen = useRef(false);
  const isCounted = filled !== undefined && of !== undefined;
  const choose = (does: Acting["does"]) => {
    hasChosen.current = true;
    act({ does, field });
  };
  const close = () => {
    act(undefined);
    // The form goes, and the keyboard goes on with the line that it was about.
    more.current?.focus();
  };
  return (
    <>
      <li className="flex min-h-(--item-h) items-center gap-x-3 py-(--space-2-5)">
        <FieldIcon is={field} />
        <div className="min-w-0 flex-1">
          <p className="font-medium wrap-anywhere">{field.name}</p>
          <p className="text-xs text-pretty text-text-2 tabular-nums">
            {typeNameOf({ is: field })}
            {isCounted &&
              `, filled in on ${filled.toLocaleString("en")} of ${of.toLocaleString("en")}`}
          </p>
        </div>
        {!locked && (
          <Menu.Root onOpenChange={(open) => open && (hasChosen.current = false)}>
            <Menu.Trigger
              ref={more}
              data-field={field.id}
              aria-label={`More for ${field.name}`}
              className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "shrink-0")}
            >
              <MoreHorizontal aria-hidden />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
                <Menu.Popup
                  className={cn(menuSurface, "w-40 outline-none")}
                  finalFocus={() => !hasChosen.current}
                >
                  <MenuItem onClick={() => choose("edit")}>Edit</MenuItem>
                  <MenuItem tone="danger" onClick={() => choose("delete")}>
                    Delete…
                  </MenuItem>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </li>
      {isEditing && !locked && (
        <li className="py-(--space-3)">
          <div className="surface-card max-w-md rounded-xl px-(--space-4) py-(--space-3) shadow-none">
            <FieldForm {...{ kind, field }} done={close} cancel={close} />
          </div>
        </li>
      )}
    </>
  );
}
