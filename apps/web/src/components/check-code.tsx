/** What two screens show, so that a person can tell that they belong together. */
export function CheckCode({ value }: { value: string }) {
  return (
    <code className="rounded-lg bg-(--wash) py-3 text-center text-xl tracking-widest">{value}</code>
  );
}
