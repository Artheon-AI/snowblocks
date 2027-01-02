import { useEffect, useState, type ComponentType, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

/**
 * A part of a page whose code only loads once somebody looks at it. Unlike `lazy` it shows no
 * fallback for code that is already here, and one that did not load can be asked for again. Whoever
 * is likely to need it soon calls `ready` first.
 */
export function later<Props extends object>(
  what: string,
  load: () => Promise<ComponentType<Props>>,
  /** What stands around the words until it is here, such as a window. */
  around: (words: ReactNode, props: Props) => ReactNode = (words) => words,
) {
  let loaded: ComponentType<Props> | undefined;
  const ready = () => load().then((part) => (loaded = part));
  function Later(props: Props) {
    const [Part, setPart] = useState(() => loaded);
    const [times, setTimes] = useState(0);
    const [failed, setFailed] = useState(-1);
    useEffect(() => {
      if (loaded) return;
      let isHere = true;
      ready().then(
        (part) => isHere && setPart(() => part),
        () => isHere && setFailed(times),
      );
      return () => {
        isHere = false;
      };
    }, [times]);
    if (Part) return <Part {...props} />;
    if (failed !== times)
      return around(
        <p role="status" className="text-text-2">
          Loading {what}…
        </p>,
        props,
      );
    return around(
      <div className="flex items-center justify-between gap-2">
        <p role="alert">Could not load the {what}</p>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => setTimes(times + 1)}
        >
          Retry
        </Button>
      </div>,
      props,
    );
  }
  return Object.assign(Later, { ready });
}
