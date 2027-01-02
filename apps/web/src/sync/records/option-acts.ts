import type { Act, OptionAct } from "./act";
import { stateOf } from "./large";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Job, OptionChange, Requests } from "./types";

/** What this person does to the stages and the other options of the team. */
export function createOptionActs({
  requests,
  store,
  options,
  boards,
  begin,
  set,
  drop,
  ask,
  queue,
  isInLine,
  steps,
  made,
  wake,
  follow,
}: {
  requests: Pick<Requests, "option">;
  store: Pick<Store, "rely">;
  options: {
    show: (id: string, change: OptionChange) => void;
    saved: (id: string, isGoing?: boolean) => void;
    drop: (id: string) => void;
  };
  boards: { refresh: () => void };
  begin: (act: Act) => Act;
  set: (id: string, change: Partial<Act>) => void;
  /** Somebody reads elsewhere what became of it. */
  drop: (id: string) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  queue: (go: () => Promise<void>) => void;
  /** Whether something else has to be saved first. */
  isInLine: () => boolean;
  steps: {
    add: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
  };
  made: () => void;
  wake: () => void;
  /** Stay with what the server does by itself until it has ended. */
  follow: (act: Act, job: Job) => void;
}) {
  /**
   * Change the options of a list, one change after the other. Every place shows it at once.
   * `refused` hears why it was not saved, and says whether somebody reads that where they are.
   */
  return function changeOption(
    change: OptionChange,
    { name, what, to, isEmpty, refused }: OptionAct,
  ): { id: string; done: Promise<void> } {
    const id = crypto.randomUUID();
    const said: Did = { did: "option", list: change.list, name, what, gave: to, isEmpty };
    const state = isInLine() ? "waiting" : "doing";
    const act = begin({ id, does: "edit", what: said, state });
    steps.add(id, said);
    made();
    options.show(id, change);
    const answered = new Promise<void>((over) =>
      queue(async () => {
        const answer = await ask(act, () => requests.option(id, change));
        if (!answer || "problem" in answer) {
          options.drop(id);
          if (answer) {
            steps.ended(id);
            if (refused(answer)) drop(id);
            else set(id, { state: "refused", problem: answer.problem });
            // What is there is something else than they saw.
            wake();
          }
          return over();
        }
        const { revision, mark, records, job } = answer;
        if (revision && mark) store.rely({ revision, mark });
        options.saved(id, !!job);
        const known = job?.run ?? mark;
        set(id, {
          ...{ state: job ? stateOf(job) : "done", what: { ...said, records } },
          ...{ ...(known && { change: known }), ...(job && { job }) },
        });
        steps.ended(id, known);
        if (job) follow(act, job);
        // A column can be new, gone or elsewhere.
        boards.refresh();
        wake();
        over();
      }),
    );
    return { id, done: answered };
  };
}
