import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { continueHere } from "@/lib/focus";
import { describe, offers, refusal, type Failed, type Latest } from "./invitation-copy";

/** Asks before a link that someone may already have stops working. */
export function RevokeQuestion({
  now,
  pending,
  failed,
  confirm,
}: {
  now: Latest;
  pending: boolean;
  failed: Failed | undefined;
  confirm: () => Promise<void>;
}) {
  if (!pending && !offers(now).revoke)
    return (
      <>
        <AlertDialogTitle>There is nothing left to revoke</AlertDialogTitle>
        <AlertDialogDescription role="alert">
          {now.state === "pending" ? "Your access changed." : `${describe(now)}.`}
        </AlertDialogDescription>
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
      <AlertDialogTitle>Revoke this invitation?</AlertDialogTitle>
      <AlertDialogDescription>The link stops working at once.</AlertDialogDescription>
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
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? "Revoking…" : "Revoke"}
        </Button>
      </div>
    </form>
  );
}
