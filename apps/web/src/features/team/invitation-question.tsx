import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { continueHere } from "@/lib/focus";
import { withArticle } from "@/lib/roles";
import {
  describe,
  offers,
  refusal,
  type Asking,
  type Failed,
  type Latest,
} from "./invitation-copy";

const questions = {
  replace: {
    ...{
      title: "Make a new link?",
      confirm: "Make new link",
      doing: "Creating…",
    },
    over: "You can’t make a new link from this one",
  },
  revoke: {
    ...{
      title: "Revoke this invitation?",
      confirm: "Revoke",
      doing: "Revoking…",
    },
    over: "There is nothing left to revoke",
  },
};

/** Why a question has no answer any more. */
function over(now: Latest) {
  if (now.state !== "pending") return `${describe(now)}.`;
  return "Your access changed.";
}

/** Asks before a link that someone may already have stops working. */
export function Question({
  act,
  invitation,
  now,
  pending,
  failed,
  confirm,
}: Asking & {
  now: Latest;
  pending: boolean;
  failed: Failed | undefined;
  confirm: () => Promise<void>;
}) {
  const question = questions[act];
  // Whoever made a new one without hearing of it repeats that here, and gets its link.
  const repeats = failed?.problem === "unknown" && act !== "revoke";
  if (!pending && !repeats && !offers(now)[act])
    return (
      <>
        <AlertDialogTitle>{question.over}</AlertDialogTitle>
        <AlertDialogDescription role="alert">{over(now)}</AlertDialogDescription>
        <AlertDialogCancel
          ref={continueHere}
          render={<Button variant="outline" className="mt-2 self-end max-sm:h-11 max-sm:w-full" />}
        >
          Close
        </AlertDialogCancel>
      </>
    );
  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void confirm();
      }}
    >
      <AlertDialogTitle>{question.title}</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {now.state === "expired"
          ? "The earlier link has expired."
          : "The earlier link stops working at once."}{" "}
        {act === "revoke"
          ? "Nobody who joined loses access."
          : `The new link also invites ${withArticle(invitation.role)} and works for 7 days.`}
      </AlertDialogDescription>
      {failed && (
        <p role="alert" className="text-pretty text-destructive">
          {refusal(failed)}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          disabled={pending}
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button
          type="submit"
          variant={act === "revoke" ? "destructive" : "default"}
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? question.doing : question.confirm}
        </Button>
      </div>
    </form>
  );
}
