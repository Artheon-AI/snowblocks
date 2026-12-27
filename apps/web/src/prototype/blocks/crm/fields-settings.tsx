// PROTOTYPE ONLY. Every field of a kind of record in one place, for the CRM's settings. Fields the
// CRM brings are listed so that nobody makes them twice. Only the team's own can be changed.
import { MoreHorizontal, Plus } from "lucide-react";
import { useState } from "react";

import { List, ListRow, Section, SettingsCard } from "../../pages/settings-parts";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { ToggleGroup, ToggleGroupItem } from "../../ui/toggle-group";
import { DeleteField, FieldForm, typeName, usedIn } from "./field-form";
import { FieldIcon } from "./field-list";
import { KIND_NAME, useCrm, type Data, type Field, type Kind } from "./model";
import { fieldsOf } from "./schema";

const KINDS: { kind: Kind; name: string }[] = [
  { kind: "company", name: "Companies" },
  { kind: "person", name: "Contacts" },
  { kind: "deal", name: "Deals" },
];

/** The rows of one kind. `locked` for someone who can only look. */
export function FieldsSettings({ locked = false }: { locked?: boolean }) {
  const data = useCrm();
  const [kind, setKind] = useState<Kind>("company");
  const [adding, setAdding] = useState(false);
  const fields = fieldsOf(data, kind);
  const own = fields.filter((field) => field.own);
  const brought = fields.filter((field) => !field.own);
  return (
    <>
      <ToggleGroup
        aria-label="Fields of"
        value={[kind]}
        onValueChange={([next]) => next && setKind(next as Kind)}
        className="self-start"
      >
        {KINDS.map((one) => (
          <ToggleGroupItem key={one.kind} value={one.kind}>
            {one.name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Section
        title="Your own fields"
        action={
          locked ? undefined : (
            <Popover open={adding} onOpenChange={setAdding}>
              <PopoverTrigger render={<Button variant="outline" size="sm" />}>
                <Plus data-icon="inline-start" />
                New field
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-(--space-3)">
                <FieldForm
                  key={kind}
                  kind={kind}
                  onDone={() => setAdding(false)}
                  onCancel={() => setAdding(false)}
                />
              </PopoverContent>
            </Popover>
          )
        }
      >
        {own.length === 0 ? (
          <p className="py-(--space-4) text-text-2">
            {KINDS.find((one) => one.kind === kind)?.name} have no fields of your own yet.
          </p>
        ) : (
          <List label={`Your own fields of ${KIND_NAME[kind].many}`}>
            {own.map((field) => (
              <OwnField key={field.id} data={data} kind={kind} field={field} locked={locked} />
            ))}
          </List>
        )}
      </Section>
      <Section title="Fields every CRM has">
        <List label={`Fields of ${KIND_NAME[kind].many}`}>
          {brought.map((field) => (
            <li key={field.id} className="flex min-h-(--line-h) items-center gap-(--space-2-5)">
              <FieldIcon field={field} />
              <span className="min-w-0 flex-1 truncate">
                {field.id === "name" ? "Name" : field.name}
              </span>
              <span className="shrink-0 text-text-2">{typeName(field)}</span>
            </li>
          ))}
        </List>
      </Section>
    </>
  );
}

function OwnField({
  data,
  kind,
  field,
  locked,
}: {
  data: Data;
  kind: Kind;
  field: Field;
  locked: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const { filled, of } = usedIn(data, kind, field);
  return (
    <>
      <ListRow
        inline
        media={<FieldIcon field={field} />}
        title={field.name}
        note={`${typeName(field)}, filled in on ${String(filled)} of ${String(of)}`}
      >
        {!locked && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={`More for ${field.name}`} />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => setEditing(true)}>Edit</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setAsking(true)}>
                Delete…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ListRow>
      {editing && (
        <li className="py-(--space-3)">
          <SettingsCard className="max-w-md py-(--space-3) shadow-none">
            <FieldForm
              kind={kind}
              field={field}
              onDone={() => setEditing(false)}
              onCancel={() => setEditing(false)}
            />
          </SettingsCard>
        </li>
      )}
      {asking && <DeleteField place={kind} field={field} close={() => setAsking(false)} />}
    </>
  );
}
