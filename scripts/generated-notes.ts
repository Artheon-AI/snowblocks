// Feed both the meaning and the written form to the Rust test, one text per line.
import { read } from "../apps/web/src/features/native-blocks/notes/read";
import { write } from "../apps/web/src/features/native-blocks/notes/write";
import { generate } from "../apps/web/test/native-blocks/notes/generated";

for (let seed = 0; seed < 1000; seed++) {
  for (const text of [generate(seed).text(), write(generate(seed).blocks())]) {
    const means = read(text);
    console.log(JSON.stringify({ text, means, written: write(means) }));
  }
}
