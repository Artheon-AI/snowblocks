/** A few short choices beside each other, one of them made. */
export function Segmented<Value extends string>({
  name,
  options,
  now,
  disabled = false,
  set,
}: {
  name: string;
  /** Each with its words. */
  options: readonly (readonly [Value, string])[];
  now: Value;
  disabled?: boolean;
  set: (value: Value) => void;
}) {
  return (
    <div className="flex w-fit rounded-lg bg-(--wash) p-0.5">
      {options.map(([option, label]) => (
        <label
          key={option}
          className="flex h-10 cursor-pointer items-center rounded-md px-3 whitespace-nowrap has-checked:bg-panel has-checked:font-medium has-checked:shadow-(--sh-card) has-focus-visible:outline-2 has-disabled:cursor-default sm:h-(--ctl-sm)"
        >
          <input
            className="sr-only"
            type="radio"
            name={name}
            checked={now === option}
            // The chosen one stays enabled, so it can keep the keyboard.
            disabled={disabled && now !== option}
            onChange={() => set(option)}
          />
          {label}
        </label>
      ))}
    </div>
  );
}
