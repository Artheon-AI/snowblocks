import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { heldUp } from "@/components/field";
import { Page } from "@/components/landing";
import { called, type Person } from "@/components/person";
import { StatusPanel, Waiting } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { CheckCode } from "@/features/account/browser-sign-in";
import { SignedInAs } from "@/features/account/signed-in-as";
import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

type Problem = components["schemas"]["Failure"]["error"];
type Known =
  | components["schemas"]["TerminalPreview"]
  | { refused: Problem }
  | { answered: "allowed" | "refused" };

/** Why a link asks for nothing any more. */
const refusals: Partial<Record<Problem, { title: string; text: string }>> = {
  sign_in_unknown: {
    title: "This sign-in link isn’t valid",
    text: "Go back to the terminal and start again.",
  },
  sign_in_used: {
    title: "This link was already used",
    text: "If you allowed it, go back to the terminal. You can end its session in Settings.",
  },
  sign_in_refused: {
    title: "This sign-in was refused",
    text: "Nobody was signed in. To try again, start again in the terminal.",
  },
  sign_in_expired: {
    title: "This link has expired",
    text: "It works for 10 minutes. Go back to the terminal and start again.",
  },
};

const answers = {
  allowed: {
    // Only the terminal knows whether it still waits.
    title: "You allowed it",
    text: "Go back to the terminal. It signs in when it asks next. You can end its session in Settings.",
  },
  refused: {
    title: "Nobody was signed in",
    text: "If you didn’t start this, you can close the page.",
  },
};

/** For a page that nobody may see inside another one. */
export function NoTerminal() {
  return <Page alert back={false} {...refusals.sign_in_unknown!} />;
}

/** A terminal wants to sign in as whoever is here. Opening its link changes nothing. */
export function ApproveTerminal({
  actor,
  client,
  request,
  person,
  refresh,
  loggedOut,
}: {
  actor: components["schemas"]["AccountContext"];
  client: SnowblocksApiClient;
  /** The last part of the link. */
  request: string;
  person: Person;
  refresh: () => void;
  loggedOut: () => void;
}) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [pending, setPending] = useState<"allow" | "refuse">();
  const [failure, setFailure] = useState("");
  const queryKey = ["terminal", request, actor.account_id];
  const preview = useQuery<Known>({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // What someone answered stays on the page, and so does a question whose answer got lost.
    refetchOnWindowFocus: ({ state }) =>
      !pending && !failure && !(state.data && "answered" in state.data),
    queryFn: async ({ signal }) => {
      const { data, error, response } = await client.POST("/api/terminal-sign-in/preview", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: { actor, request },
      });
      if (data) return data;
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
    const know = async (known: Known) => {
      // A check that is under way would say that the link was used.
      await cache.cancelQueries({ queryKey });
      whileShown(() => cache.setQueryData<Known>(queryKey, known));
    };
    try {
      const { response, error } = await client.POST("/api/terminal-sign-in/answer", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor, request, allow },
      });
      if (response.status === 204) return await know({ answered: allow ? "allowed" : "refused" });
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
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl text-balance">
            Sign in to the command line?
          </h1>
          <p className="text-pretty wrap-anywhere text-text-2">
            A terminal that calls itself{" "}
            <bdi className="font-medium text-foreground">{data.name}</bdi> wants to use{" "}
            <strong className="font-medium text-foreground">{window.location.host}</strong> as{" "}
            <strong className="font-medium text-foreground">{called(person)}</strong>.
          </p>
        </header>
      }
    >
      <div className="surface-card flex flex-col gap-4 rounded-xl p-4">
        <CheckCode value={data.code} />
        <p className="text-pretty">
          Allow it only if you started this and your terminal shows the same code. It can then do
          everything you can.
        </p>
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
