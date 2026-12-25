import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { heldUp } from "@/components/field";
import { Page } from "@/components/landing";
import type { Person } from "@/components/person";
import { StatusPanel, Waiting } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { SignedInAs } from "@/features/account/signed-in-as";
import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

type Problem = components["schemas"]["Failure"]["error"];
type Text = { title: string; text: string };
/** What the client of the API gives for a request. */
type Reply<T> = Promise<{ data?: T; error?: { error: Problem }; response: Response }>;
type Options = typeof privateRequest & { signal: AbortSignal };
type Known<Asked> = { asked: Asked } | { refused: Problem } | { answered: "allowed" | "refused" };

/** Who is here to answer. */
export type Answerer = {
  actor: components["schemas"]["AccountContext"];
  client: SnowblocksApiClient;
  person: Person;
  refresh: () => void;
  loggedOut: () => void;
};

/**
 * Something outside of this browser wants to sign in as whoever is here, and has a link that leads
 * to this page. Opening it changes nothing, and only one answer counts.
 */
export function Question<Asked, Answer>({
  who: { actor, client, person, refresh, loggedOut },
  link,
  refusals,
  answers,
  look,
  send,
  answered,
  header,
  children,
}: {
  who: Answerer;
  /** What asks, and the last part of its link. */
  link: [what: string, request: string];
  /** Why a link asks for nothing any more. */
  refusals: Partial<Record<Problem, Text>>;
  answers: Record<"allowed" | "refused", Text>;
  look: (options: Options) => Reply<Asked>;
  send: (allow: boolean, options: Options) => Reply<Answer>;
  /** The instance knows the answer now. */
  answered?: (answer: Answer | undefined) => void;
  header: (asked: Asked) => { title: ReactNode; text: ReactNode };
  children: (asked: Asked) => ReactNode;
}) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [pending, setPending] = useState<"allow" | "refuse">();
  const [failure, setFailure] = useState("");
  const queryKey = [...link, actor.account_id];
  const preview = useQuery<Known<Asked>>({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // What someone answered stays on the page, and so does a question whose answer got lost.
    refetchOnWindowFocus: ({ state }) =>
      !pending && !failure && !(state.data && "answered" in state.data),
    queryFn: async ({ signal }) => {
      const { data, error, response } = await look({
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
      if (data) return { asked: data };
      if (response.status === 401) whileShown(refresh);
      if (error && (refusals[error.error] || error.error === "rate_limited"))
        return { refused: error.error };
      throw new Error("Cannot check the link");
    },
  });

  async function answer(allow: boolean) {
    if (pending) return;
    setPending(allow ? "allow" : "refuse");
    setFailure("");
    let problem: Problem | undefined;
    const know = async (known: Known<Asked>) => {
      // A check that is under way would say that the link was used.
      await cache.cancelQueries({ queryKey });
      whileShown(() => cache.setQueryData<Known<Asked>>(queryKey, known));
    };
    try {
      const { data, response, error } = await send(allow, {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        await know({ answered: allow ? "allowed" : "refused" });
        return whileShown(() => answered?.(data));
      }
      if (response.status === 401) return whileShown(refresh);
      problem = error?.error;
    } catch {
      // It may have arrived. The same answer again is not a second one.
    } finally {
      setPending(undefined);
    }
    if (problem && refusals[problem]) await know({ refused: problem });
    else
      setFailure(
        (problem && heldUp[problem]) ??
          "Could not confirm your answer. Check your connection and try again.",
      );
  }

  const { data } = preview;
  if (preview.isPending) return <Waiting />;
  const limited = data && "refused" in data && data.refused === "rate_limited";
  if (!data || limited)
    return (
      <Page
        key="unchecked"
        alert
        back={false}
        title={limited ? "Too many attempts" : "Could not check the link"}
        text={limited ? "Wait a minute and try again." : "Check your connection and try again."}
      >
        <Button
          className="max-sm:h-11"
          disabled={preview.isFetching}
          focusableWhenDisabled
          onClick={() => void preview.refetch()}
        >
          Retry
        </Button>
      </Page>
    );
  if ("answered" in data)
    return <Page key={data.answered} alert back={false} {...answers[data.answered]} />;
  if ("refused" in data)
    return <Page key={data.refused} alert back={false} {...refusals[data.refused]!} />;
  const { title, text } = header(data.asked);
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl text-balance wrap-anywhere">
            {title}
          </h1>
          <p className="text-pretty wrap-anywhere text-text-2">{text}</p>
        </header>
      }
    >
      <div className="surface-card flex flex-col gap-4 rounded-xl p-4">
        {children(data.asked)}
        {failure && (
          <p role="alert" className="text-pretty text-destructive">
            {failure}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1 max-sm:h-11"
            disabled={!!pending}
            focusableWhenDisabled
            onClick={() => void answer(false)}
          >
            {pending === "refuse" ? "Refusing…" : "Don’t allow"}
          </Button>
          <Button
            className="flex-1 max-sm:h-11"
            disabled={!!pending}
            focusableWhenDisabled
            onClick={() => void answer(true)}
          >
            {pending === "allow" ? "Allowing…" : "Allow"}
          </Button>
        </div>
      </div>
      <SignedInAs
        {...{ client, actor, person }}
        label="Use another account"
        changed={loggedOut}
        locked={!!pending}
      />
    </StatusPanel>
  );
}
