import { Page } from "@/components/landing";
import { called } from "@/components/person";
import { leaveFor } from "@/lib/leave-for";
import { Question, type Answerer } from "./question";

const again = "Go back to your agent and connect it again.";

/** Why a link asks for nothing any more. */
const refusals = {
  sign_in_unknown: {
    title: "This request isn’t valid",
    text: `It doesn’t say where the access should go, so nothing was connected. ${again}`,
  },
  sign_in_used: {
    title: "This request was already used",
    text: "If you allowed it, your agent is connected. You can disconnect it in Settings.",
  },
  sign_in_refused: {
    title: "This request was refused",
    text: `Nothing was connected. If you want it after all, ${again.charAt(0).toLowerCase()}${again.slice(1)}`,
  },
  sign_in_expired: { title: "This request has expired", text: again },
};

const answers = {
  allowed: {
    title: "Your agent is connected",
    text: "You can go back to it.",
  },
  refused: {
    title: "Nothing was connected",
    text: "You can close this page.",
  },
};

/** For a request that nobody can allow, and for a page that nobody may see inside another one. */
export function NoAgent() {
  return <Page alert back={false} {...refusals.sign_in_unknown} />;
}

/**
 * A program such as Claude Code wants to work as whoever is here. Its name is what it says about
 * itself, so the page also says where the access goes, which nobody can make up.
 */
export function ApproveAgent({
  request,
  ...who
}: Answerer & {
  /** The last part of the link. */
  request: string;
}) {
  const { actor, client, person } = who;
  return (
    <Question
      {...{ who, refusals, answers }}
      link={["agent", request]}
      look={(options) =>
        client.POST("/api/agent-access/preview", { ...options, body: { actor, request } })
      }
      send={(allow, options) =>
        client.POST("/api/agent-access/answer", { ...options, body: { actor, request, allow } })
      }
      // The agent waits there for the answer.
      answered={(answer) => answer?.go_to && leaveFor(answer.go_to)}
      header={({ name, address }) => ({
        title: (
          <>
            Connect <bdi>{name}</bdi>?
          </>
        ),
        text: (
          <>
            It wants to use <strong className="font-medium text-foreground">{address}</strong> as{" "}
            <strong className="font-medium text-foreground">{called(person)}</strong>.
          </>
        ),
      })}
    >
      {({ goes_to: website }) => (
        <>
          <p className="rounded-lg border border-hair bg-secondary p-3 text-pretty wrap-anywhere">
            {website ? "The access goes to " : "The access goes to a program on "}
            <strong className="font-medium">{website ?? "this machine"}</strong>.
          </p>
          <p className="text-pretty text-text-2">
            Allow it only if you just started this. It can then do everything you can, except change
            your password or sign in anyone else. You can disconnect it in Settings.
          </p>
        </>
      )}
    </Question>
  );
}
