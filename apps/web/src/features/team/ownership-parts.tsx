import type { ReactNode } from "react";

import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { continueHere } from "@/lib/focus";
import type { TeamProps } from "./types";

export type Departing = "leave" | "delete";
export type Departed = "done" | "refused" | "signed_out" | "unknown";
export type OwnershipProps = TeamProps & {
  /** End this person's own access. The page moves on by itself once that is done. */
  depart: (act: Departing) => Promise<Departed>;
};

/** A question that no longer has an answer, because of what someone did meanwhile. */
export function Over({ title, text }: { title: string; text: string }) {
  return (
    <>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription role="alert">{text}</AlertDialogDescription>
      <AlertDialogCancel
        ref={continueHere}
        render={<Button variant="outline" className="mt-2 self-end max-sm:h-11 max-sm:w-full" />}
      >
        Close
      </AlertDialogCancel>
    </>
  );
}

export function Buttons({
  pending,
  label,
  doing,
  destructive = false,
}: {
  pending: boolean;
  label: string;
  doing: string;
  destructive?: boolean;
}) {
  return (
    <div className="mt-2 flex justify-end gap-2">
      <AlertDialogCancel
        disabled={pending}
        render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
      >
        Cancel
      </AlertDialogCancel>
      <Button
        type="submit"
        variant={destructive ? "destructive" : "default"}
        className="max-sm:h-11 max-sm:flex-1"
        disabled={pending}
        focusableWhenDisabled
      >
        {pending ? doing : label}
      </Button>
    </div>
  );
}

export function Problem({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-pretty wrap-anywhere text-destructive">
      {children}
    </p>
  );
}

export type Shared = {
  workspace: TeamProps["workspace"];
  pending: boolean;
  setPending: (pending: boolean) => void;
};
