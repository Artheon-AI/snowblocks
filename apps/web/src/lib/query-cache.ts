import { QueryClient } from "@tanstack/react-query";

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
