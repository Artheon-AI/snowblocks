// Whatever the command line suggests has to work in another shell or folder too. The journeys that
// run it check every answer with this.
import assert from "node:assert/strict";

type Chosen = { because: string; address?: string; workspace_id?: string };
type Placed = {
  where: { instance: Chosen; workspace?: Chosen };
  outcome?: string;
  error?: string;
  next?: string;
  next_command?: string;
  repeat?: string;
  near?: string[];
};

/**
 * A command in an answer, also inside a sentence. Help and `login ADDRESS` are the same everywhere,
 * and `server` and `setup` are about the machine and not about an instance somewhere.
 */
const suggested =
  /snowblocks (?!program |server |setup\b|\S.* --help|login(?! --wait))(?:'[^']*'|[^.\n]|\.(?=\S))+/g;
/** Those that are in no workspace. Every other one, also a new one, has to name it. */
const inNone =
  /snowblocks (login|status|open|logout|account|admin|instance|version|invite accept|workspace (list|use|create))\b/;

/** Whoever runs what `text` suggests, in another shell or folder, needs these words in it. */
export function names(text: string, instance?: string, workspace?: string) {
  for (const command of text.match(suggested) ?? [])
    for (const word of [instance, inNone.test(command) ? undefined : workspace])
      assert(command.includes(word ?? ""), `It lacks ${word}: ${command}\n${text}`);
}

/**
 * Everything that an answer in JSON suggests names where it acted, if that was chosen for this
 * command, shell or folder. A default counts everywhere, but can change. So what confirms something
 * or follows a lost answer always names the place, and the workspace by its ID.
 */
export function namesItsPlace(output: string) {
  // The answer of an operation can be anything, and `block watch` prints several.
  if (!/^{\n[^]*"where": {/.test(output)) return;
  const { where, outcome, error, ...answer } = JSON.parse(output) as Placed;
  const { instance, workspace } = where;
  const later = outcome === "unknown" || error === "not_confirmed";
  const counts = (chosen?: Chosen) =>
    later || ["option", "environment", "folder"].includes(chosen?.because ?? "");
  names(
    [answer.next, answer.next_command, answer.repeat, ...(answer.near ?? [])].join("\n"),
    counts(instance) ? instance.address : undefined,
    workspace && counts(workspace) ? (later ? workspace.workspace_id : " -w ") : undefined,
  );
}
