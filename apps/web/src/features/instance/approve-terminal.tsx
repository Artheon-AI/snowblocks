import { CheckCode } from "@/components/check-code";
import { Page } from "@/components/landing";
import { called } from "@/components/person";
import { Question, type Answerer } from "./question";

/** Why a link asks for nothing any more. */
const refusals = {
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
  return <Page alert back={false} {...refusals.sign_in_unknown} />;
}

/** A terminal wants to sign in as whoever is here. */
export function ApproveTerminal({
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
      link={["terminal", request]}
      look={(options) =>
        client.POST("/api/terminal-sign-in/preview", { ...options, body: { actor, request } })
      }
      send={(allow, options) =>
        client.POST("/api/terminal-sign-in/answer", { ...options, body: { actor, request, allow } })
      }
      header={({ name }) => ({
        title: "Sign in to the command line?",
        text: (
          <>
            A terminal that calls itself <bdi className="font-medium text-foreground">{name}</bdi>{" "}
            wants to use{" "}
            <strong className="font-medium text-foreground">{window.location.host}</strong> as{" "}
            <strong className="font-medium text-foreground">{called(person)}</strong>.
          </>
        ),
      })}
    >
      {({ code }) => (
        <>
          <CheckCode value={code} />
          <p className="text-pretty">
            Allow it only if you started this and your terminal shows the same code. It can then do
            everything you can.
          </p>
        </>
      )}
    </Question>
  );
}
