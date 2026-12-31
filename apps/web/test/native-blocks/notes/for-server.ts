// Feed both the meaning and the written form to the Rust test, one text per line.
import { read } from "@/features/native-blocks/notes/read";
import { write } from "@/features/native-blocks/notes/write";
import { generate } from "./generated";

function example(text: string) {
  const means = read(text);
  console.log(JSON.stringify({ text, means, written: write(means) }));
}

for (const length of [1982, 1983, 1990]) example(`[Label](a.example/${"x".repeat(length)})`);
for (let seed = 0; seed < 1000; seed++) {
  example(generate(seed).text());
  example(write(generate(seed).blocks()));
}
