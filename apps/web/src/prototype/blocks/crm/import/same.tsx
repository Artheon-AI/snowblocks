// PROTOTYPE ONLY. A name or a phone number that is there already only looks like the same record.
// What comes in is a new one, unless somebody says here that it is the same.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../../ui/select";

const CHOICES = [
  { value: "new", label: "New record" },
  { value: "same", label: "The same one" },
];

export function SamePick({
  name,
  same,
  onChange,
}: {
  name: string;
  same: boolean;
  onChange: (same: boolean) => void;
}) {
  return (
    <Select
      items={CHOICES}
      value={same ? "same" : "new"}
      onValueChange={(next) => onChange(next === "same")}
    >
      <SelectTrigger size="sm" aria-label={`What ${name} is`} className="w-34 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {CHOICES.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** With one more in it, or without it. */
export function toggled<T>(all: ReadonlySet<T>, one: T, on: boolean): ReadonlySet<T> {
  const next = new Set(all);
  if (on) next.add(one);
  else next.delete(one);
  return next;
}
