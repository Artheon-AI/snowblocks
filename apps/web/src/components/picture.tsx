import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, use, type ReactNode } from "react";

import { privateRequest } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Who asks for the pictures on this part of the screen, and where. */
type Source = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  /** Where they are kept, unless that is the cache of the page. */
  cache?: QueryClient;
};
export const PictureSource = createContext<Source | null>(null);

const pictures = ["pictures"];
/** They are gone from this page with the session that could load them. */
export const forgetPictures = (cache: QueryClient) => cache.removeQueries({ queryKey: pictures });

class Refused extends Error {}

/** What an ID stands for never changes, so it is loaded once and only kept in memory. */
function usePicture(id: string | null | undefined) {
  const source = use(PictureSource);
  const own = useQueryClient();
  const { data } = useQuery(
    {
      queryKey: [...pictures, source?.actor, id],
      enabled: !!source && !!id,
      staleTime: Infinity,
      gcTime: 60_000,
      networkMode: "always",
      retry: (count, error) => count < 2 && !(error instanceof Refused),
      queryFn: async ({ signal }) => {
        const { client, actor } = source!;
        const { data, response } = await client.POST("/api/pictures/{picture_id}", {
          ...privateRequest,
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
          params: { path: { picture_id: id! } },
          body: actor,
        });
        // Someone replaced it. The next list of people says so.
        if (response.status === 404) return null;
        // It is still there for whoever signs in again.
        if (response.status === 401) throw new Refused();
        if (!data) throw new Error("Picture unavailable");
        return `data:${data.type};base64,${data.image}`;
      },
    },
    source?.cache ?? own,
  );
  return id ? data : undefined;
}

/**
 * A picture, or what stands in its place until there is one. Whoever it is of is named beside it
 * or in a label.
 */
export function Picture({
  id,
  className,
  plain,
  children,
}: {
  id: string | null | undefined;
  /** Its size and shape. */
  className: string;
  /** How it looks without a picture. */
  plain: string;
  children: ReactNode;
}) {
  const image = usePicture(id);
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden",
        className,
        // A logo that can be seen through was drawn for a white page.
        image ? "bg-white" : plain,
      )}
    >
      {image ? <img src={image} alt="" className="size-full object-cover" /> : children}
    </span>
  );
}

/** Stands for a workspace. Its name is always beside it. */
export function WorkspacePicture({
  workspace: { name, picture },
  className,
}: {
  workspace: { name: string; picture?: string | null };
  className: string;
}) {
  return (
    <Picture id={picture} className={className} plain="bg-(--p-slate) text-white">
      {Array.from(name)[0]}
    </Picture>
  );
}
