import type { QueryClient } from "@tanstack/react-query";

import { useAskBeforeLeaving, useLosing } from "./unsaved";

/** For every control that makes this device forget unfinished changes. Says nothing without any. */
export function Losing({ cache }: { cache: QueryClient | QueryClient[] }) {
  const text = useLosing(cache);
  return text ? <p className="text-pretty font-medium">{text}</p> : null;
}

/** The browser asks before it takes unfinished changes away. */
export function AskBeforeLeaving() {
  useAskBeforeLeaving();
  return null;
}
