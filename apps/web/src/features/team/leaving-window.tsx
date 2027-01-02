import { useRef, useState } from "react";

import { called, PersonName } from "@/components/person";
import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { editsRecords } from "@/lib/roles";
import { sayLeft, totalOf, useLeftBehind, type Broke, type Leaver } from "./left-behind";
import { Problem } from "./ownership-parts";
import type { Member, TeamProps } from "./types";

/** What became of ending their access. */
export type Removed = "gone" | "recipient_unavailable" | "unknown" | "refused";

/**
 * Ends the access of somebody and hands over what they leave, or only the latter for somebody who
 * left already. Their access ends first, so nothing is added to what goes over.
 */
export function LeavingWindow({
  leaver,
  members,
  remove,
  done,
  ...props
}: TeamProps & {
  leaver: Leaver;
  /** As they are now. One of them can leave or become a Viewer while this is open. */
  members: Member[];
  /** Missing for somebody who left already. */
  remove?: (to?: string) => Promise<Removed>;
  /** Everything is over. `heir` is missing where nothing had to go to anybody. */
  done: (heir?: Member) => void;
}) {
  const { left, moved, isMoving, broke, load, give } = useLeftBehind(props, leaver.account_id);
  const others = members.filter(
    (one) => one.account_id !== leaver.account_id && editsRecords(one.role),
  );
  const [chosen, choose] = useState<string>();
  const heir = others.find((one) => (chosen ? one.account_id === chosen : one.current));
  const [isRemoving, setRemoving] = useState(false);
  const [isGone, setGone] = useState(!remove);
  const [problem, setProblem] = useState<Exclude<Removed, "gone" | "refused">>();
  const trigger = useRef<HTMLButtonElement>(null);

  const name = called(leaver);
  const count = typeof left === "object" ? totalOf(left) : undefined;
  const isBusy = isRemoving || isMoving;
  /** They joined again, so what is left is theirs. */
  const isBack = broke === "access_changed";
  /** Nobody heard of the last part, and it turns out that it was all. */
  const isOver = broke === "unknown" && count === 0;
  const has = count !== undefined && count > 0;
  const canGo = !isBusy && !isBack && count !== undefined && (!has || !!heir);

  async function go() {
    if (!canGo) return;
    if (isOver) return done(heir);
    const to = has ? heir : undefined;
    setProblem(undefined);
    if (remove && !isGone) {
      setRemoving(true);
      const removed = await remove(to?.account_id);
      setRemoving(false);
      if (removed === "refused") return;
      if (removed !== "gone") return setProblem(removed);
      setGone(true);
    }
    if (!to) return done();
    const went = await give(to.account_id);
    if (went !== undefined) done(went ? to : undefined);
  }
  const act = isOver ? "Done" : !isGone ? "Remove" : moved || broke ? "Go on" : "Hand over";
  const doing = isRemoving ? "Removing…" : "Handing over…";
  const { workspace } = props;
  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void go();
      }}
    >
      <AlertDialogTitle>
        {!isGone
          ? `Remove ${name} from ${workspace.name}?`
          : remove
            ? `${name} no longer has access to ${workspace.name}`
            : `Hand over what ${name} left?`}
      </AlertDialogTitle>
      <AlertDialogDescription>
        {!isGone
          ? "They lose access at once. Their account stays."
          : remove
            ? "What they had goes to somebody else."
            : `They no longer have access to ${workspace.name}.`}
      </AlertDialogDescription>
      {left === undefined && !isMoving && (
        <p role="status" className="text-text-3">
          Counting their records and open tasks…
        </p>
      )}
      {isOver && <p role="status">Nothing is left. All of it went over.</p>}
      {broke && !isOver && (
        <Problem>
          {moved > 0 && `${moved.toLocaleString("en")} went over. `}
          {has && `${sayLeft(left as Record<string, number>)} ${count === 1 ? "is" : "are"} left. `}
          {whyOf[broke]}
        </Problem>
      )}
      {left === "failed" && !isMoving && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert">
            {moved || broke
              ? "Could not count what is left."
              : "Could not count their records and open tasks."}
          </p>
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={load}>
            Retry
          </Button>
        </div>
      )}
      {has && !isMoving && !isBack && (
        <div className="mt-1 flex flex-col gap-(--space-1-5)">
          <span id="new-owner" className="font-medium">
            Their {sayLeft(left as Record<string, number>)} {count === 1 ? "goes" : "go"} to
          </span>
          <Select
            value={heir?.account_id ?? null}
            readOnly={isBusy}
            onValueChange={(next) => {
              // It also reports that the chosen one is no longer in the list.
              if (!next) return;
              setProblem(undefined);
              choose(next);
            }}
          >
            <SelectTrigger
              ref={trigger}
              aria-labelledby="new-owner new-owner-value"
              aria-invalid={!heir || undefined}
              className="w-full sm:h-(--ctl-lg)"
            >
              <span id="new-owner-value" className="min-w-0 truncate">
                <SelectValue>
                  {() => (heir ? <Heir member={heir} /> : "Choose somebody else")}
                </SelectValue>
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {others.map((member) => (
                  <SelectItem key={member.account_id} value={member.account_id}>
                    <Heir member={member} />
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
      {isMoving && (
        <p role="status" className="tabular-nums">
          {moved.toLocaleString("en")} of {(moved + (count ?? 0)).toLocaleString("en")} went to{" "}
          {heir ? called(heir) : "somebody else"}
        </p>
      )}
      {problem && (
        <Problem>
          {problem === "unknown"
            ? `Could not confirm that ${name} was removed. Try again.`
            : whyOf[problem]}
        </Problem>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          disabled={isRemoving}
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          {isBusy || isBack || (isGone && remove) ? "Close" : "Cancel"}
        </AlertDialogCancel>
        {!isBack && (
          <Button
            type="submit"
            variant={isGone ? "default" : "destructive"}
            className="max-sm:h-11 max-sm:flex-1"
            disabled={!canGo}
            focusableWhenDisabled
          >
            {isBusy ? doing : act}
          </Button>
        )}
      </div>
    </form>
  );
}

const whyOf: Record<Broke, string> = {
  recipient_unavailable: "Whoever you chose can no longer take them. Choose somebody else.",
  access_changed: "They are a member again, so this stays with them.",
  forbidden: "You can no longer hand them over.",
  unknown: "The connection broke off. Go on once it is back.",
};

function Heir({ member }: { member: Member }) {
  return (
    <>
      <PersonName person={member} />
      {member.current && " (you)"}
    </>
  );
}
