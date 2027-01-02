import { read } from "@/features/native-blocks/notes/read";
import { byLines } from "@/features/native-blocks/notes/together";
import { write } from "@/features/native-blocks/notes/write";
import type { Choice, Own, Sent } from "@/sync/records/together";
import { chances } from "./generated";
import { mergeThere } from "./server";

const from = (text: string): Own => ({ base: text, saved: text, mine: text });
/** The words that nobody else writes. */
const wordsIn = (text: string): string[] => text.match(/\bw\d+[a-z]\b/g) ?? [];
/** Whether the words that two texts share stand in another order. */
function isMoved(one: string, other: string) {
  const [some, others] = [wordsIn(one), wordsIn(other)];
  const shared = some.filter((word) => others.includes(word));
  return shared.join() !== others.filter((word) => some.includes(word)).join();
}

/**
 * Several people type in one note. Saves and answers are late or lost, others come in between, and
 * everybody hears of the rest at some time. `takesAll` answers each question with both.
 */
export function writeTogether(seed: number, takesAll: boolean) {
  const chance = chances(seed);
  const upTo = (most: number) => Math.floor(chance() * most);
  const pick = <One>(all: One[]) => all[upTo(all.length)]!;
  const begin = write(
    read(pick(["", "one", "- one\n- two", "## Head\n\none\ntwo\n\n1. a\n2. b\n\nend"])),
  );
  let saved = begin;
  let version = 1;
  const done = new Map<
    string,
    { version: number; conflicts: ReturnType<typeof mergeThere>["conflicts"] }
  >();
  type Writer = {
    name: string;
    own: Own;
    knows: number;
    sent?: { id: string; what: Sent; did?: boolean } | undefined;
  };
  const writers: Writer[] = ["a", "b", ...(chance() < 0.3 ? ["c"] : [])].map((name) => ({
    ...{ name, own: from(begin), knows: 1 },
  }));
  const typed = new Set<string>();
  /** What somebody chose to give up, and what then stands there twice. */
  const [gone, twice] = [new Set<string>(), new Set<string>()];
  let hasMoved = false;
  let count = 0;
  let ids = 0;
  const log: string[] = [];
  function type(one: Writer) {
    const word = `w${String(count++)}${one.name}`;
    typed.add(word);
    const lines = one.own.mine.split("\n");
    const at = upTo(lines.length);
    const how = chance();
    if (how < 0.55 && lines[at]) lines[at] += ` ${word}`;
    else if (how < 0.7 && lines[at]) lines[at] += `\n${word}`;
    else
      lines.splice(
        at + (chance() < 0.5 ? 1 : 0),
        0,
        "",
        `${pick(["", "- ", "1. ", "[ ] ", "## "])}${word}`,
        "",
      );
    one.own = { ...one.own, mine: write(read(lines.join("\n"))) };
    log.push(`${one.name} types ${JSON.stringify(one.own.mine)}`);
  }
  const act = {
    send: (one: Writer) => {
      const what = one.sent ? undefined : byLines.sending(one.own);
      if (!what) return;
      one.sent = { id: `${one.name}${String(ids++)}`, what };
      log.push(`${one.name} sends ${JSON.stringify(what)}`);
    },
    /** It arrives, maybe once more. */
    arrive: ({ sent }: Writer) => {
      if (!sent) return;
      sent.did = true;
      if (done.has(sent.id)) return;
      const { saw, want } = sent.what;
      const { text, conflicts } = mergeThere(saw, saved, want);
      // The server counts lines, so of a line that both changed it can keep both versions.
      for (const line of saw.split("\n"))
        if (![saved, want].some((one) => one.split("\n").includes(line)))
          wordsIn(line).forEach((word) => twice.add(word));
      // For the same reason it can move what somebody added away from the line it was added to.
      hasMoved ||= isMoved(saved, text) || isMoved(want, text);
      if (text !== saved) version++;
      saved = text;
      done.set(sent.id, { version, conflicts });
      log.push(`saved ${JSON.stringify(saved)} ${JSON.stringify(conflicts)}`);
    },
    /** The answer arrives, with the text of that moment or, after a lost one, with that of now. */
    hear: (one: Writer) => {
      const answer = one.sent && done.get(one.sent.id);
      if (!answer) return;
      // An erase takes along what the server kept of an answer, and then the text has to tell. In
      // doubt a line is there twice, because nobody may lose one.
      const isForgotten = chance() < 0.15;
      hasMoved ||= isForgotten;
      const conflicts = isForgotten ? byLines.missed!(one.sent!.what, saved) : answer.conflicts;
      one.own = byLines.answered(one.own, one.sent!.what, saved, conflicts);
      [one.knows, one.sent] = [version, undefined];
      log.push(`${one.name} is answered: ${JSON.stringify(one.own)}`);
    },
    news: (one: Writer) => {
      if (one.sent || one.knows === version) return;
      one.own = byLines.heard(one.own, saved);
      one.knows = version;
      log.push(`${one.name} hears: ${JSON.stringify(one.own)}`);
    },
    choose: (one: Writer) => {
      const questions = byLines.questions(one.own);
      if (!questions.length) return;
      const at = upTo(questions.length);
      const choice = takesAll ? "both" : pick<Choice>(["saved", "mine", "both"]);
      const { saved: theirs = "", mine = "" } = questions[at]!;
      const [out, stays] =
        choice === "saved" ? [mine, theirs] : [choice === "mine" ? theirs : "", mine];
      wordsIn(out)
        .filter((word) => !wordsIn(stays).includes(word))
        .forEach((word) => gone.add(word));
      if (choice === "both")
        wordsIn(theirs)
          .filter((word) => wordsIn(mine).includes(word))
          .forEach((word) => twice.add(word));
      one.own = byLines.choose(one.own, at, choice);
      log.push(`${one.name} chooses ${choice}: ${JSON.stringify(one.own)}`);
    },
  };
  /** Nobody may lose a word of theirs from their own screen, unless somebody chose so. */
  function look(one: Writer) {
    const here = wordsIn(one.own.mine);
    for (const word of typed)
      if (word.endsWith(one.name) && !gone.has(word) && !here.includes(word))
        throw new Error(`seed ${seed}: ${one.name} lost ${word}\n${log.join("\n")}`);
  }
  for (let step = 0; step < 60; step++) {
    const one = pick(writers);
    const how = chance();
    if (how < 0.4) type(one);
    else if (how < 0.55) act.send(one);
    else if (how < 0.7) act.arrive(one);
    else if (how < 0.8) act.hear(one);
    else if (how < 0.95) act.news(one);
    else act.choose(one);
    writers.forEach(look);
  }
  for (let round = 0; round < 40; round++)
    for (const one of writers) {
      for (const what of [act.arrive, act.hear, act.news, act.send, act.arrive, act.hear])
        what(one);
      while (byLines.questions(one.own).length) act.choose(one);
    }
  const there = wordsIn(saved);
  for (const { own } of writers)
    if (own.mine !== saved) throw new Error(`seed ${seed}: not the same\n${log.join("\n")}`);
  for (const word of typed) {
    const times = there.filter((one) => one === word).length;
    if (gone.has(word) ? false : times === 0 || (times > 1 && !hasMoved && !twice.has(word)))
      throw new Error(`seed ${seed}: ${word} is there ${times} times\n${log.join("\n")}`);
  }
  return { hasMoved };
}
