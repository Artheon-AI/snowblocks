import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { useAskBeforeLeaving, useLosing } from "./unsaved";

/**
 * For every control that makes this device forget unfinished changes. Says nothing without any.
 * Where somebody signs out as `actor`, the notes that wait on this device go as well.
 */
export function Losing({
  cache,
  actor,
}: {
  cache: QueryClient | QueryClient[];
  actor?: Parameters<typeof useLosing>[1];
}) {
  const text = useLosing(cache, actor);
  return text ? <p className="text-pretty font-medium">{text}</p> : null;
}

/** The browser asks before it takes unfinished changes away. */
export function AskBeforeLeaving() {
  const cache = useQueryClient();
  useAskBeforeLeaving(() => [cache]);
  return null;
}
