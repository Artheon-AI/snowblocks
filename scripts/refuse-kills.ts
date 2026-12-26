// A hook that reads each shell command an agent is about to run, and refuses the ones that kill by
// name or pattern, or close Docker Desktop. See .claude/settings.json. Anything it does not understand goes through.

const program = String.raw`(?:\S*/)?(?:pkill|killall|docker\s+desktop\s+(?:stop|restart))(?=[\s;&|)"'\`]|$)`;
/** What can stand between the start of a command and the program. */
const before = [
  String.raw`(?:do|then|else|if|while|until|command|exec|nohup|time|\w+=\S*)\s+`,
  String.raw`(?:sudo|xargs|env)\s+(?:-[ugnPLI]\s+\S+\s+|-\S+\s+)*`,
].join("|");
const call = new RegExp(String.raw`(?:^|[;&|({!])\s*(?:${before})*${program}`, "m");

/** What makes a quoted text a command or a program: bash -c "...", eval "...", execSync("..."). */
const runs =
  /\b(?:(?:ba|z)?sh|node|bun|python3?)\s+(?:-\S+\s+)*-\w*[ce]\s*$|\beval\s+$|(?:exec|spawn|system|popen|run|Command::new)\w*\(\s*\[?\s*$/i;
/** A comment, a quoted text, or the lines between <<NAME and NAME. */
const texts =
  /(?<=^|\s)#.*|'([^']*)'|"((?:\\[^]|[^"\\])*)"|(<<-?\s*(['"]?)(\w+)\4)(.*)\n([^]*?)(?:\n\s*\5(?=\s|$)|$(?![^]))/gm;

/** Whether this command would call one of them, and not only mention it. */
export function killsByName(command: string): boolean {
  let found = false;
  const rest = command.replace(texts, (...match) => {
    const [, single, double, here, , , sameLine, lines] = match as (string | undefined)[];
    if (here !== undefined) {
      // A script that is written now is run later.
      found ||= lines!.split("\n").some(killsByName);
      return ` ${sameLine!}\n`;
    }
    const text = single ?? double?.replaceAll(/\\([^])/g, "$1");
    if (text === undefined) return "";
    const at = match.find((part) => typeof part === "number") as number;
    if (runs.test(command.slice(0, at))) found ||= killsByName(text);
    else if (double !== undefined)
      found ||= [...double.matchAll(/\$\(([^)]*)/g)].some(([, inner]) => killsByName(inner!));
    return "''";
  });
  return found || call.test(rest);
}

if (import.meta.main)
  try {
    const { tool_input } = (await Bun.stdin.json()) as { tool_input: { command: string } };
    if (killsByName(tool_input.command)) {
      console.error(
        "Do not kill by name or pattern. It also ends programs of the user and of other agents. Signal the process ID you recorded when you started it: `command & id=$!`, later `kill $id`. Docker Desktop stays open, also when you started it.",
      );
      // The only exit code that refuses the command.
      process.exitCode = 2;
    }
  } catch {
    // Not a command that this can read.
  }
