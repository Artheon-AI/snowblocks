/** What a name ends with, which says what it is. */
const endingOf = (name: string) => /.(\.[^.\s]{1,16})$/u.exec(name)?.[1] ?? "";

/** The name of a file on one line. Where it is too long its ending is still there. */
export function FileName({ name, className = "" }: { name: string; className?: string }) {
  const ending = endingOf(name);
  return (
    <span className={`flex min-w-0 ${className}`}>
      <span className="sr-only">{name}</span>
      <span aria-hidden className="truncate">
        {name.slice(0, name.length - ending.length)}
      </span>
      {ending && (
        <span aria-hidden className="shrink-0">
          {ending}
        </span>
      )}
    </span>
  );
}
