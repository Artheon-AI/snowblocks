import { QueryClient } from "@tanstack/react-query";

/** The last answer to any question under this key. */
export const latestIn = <T>(cache: QueryClient, queryKey: readonly string[]) =>
  cache.getQueriesData<T>({ queryKey }).findLast(([, data]) => !!data)?.[1];

/** Everything the page knows of one instance. No two instances ever share one. */
export const newCache = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  });
