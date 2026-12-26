import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

// Our own writer for .tar.gz, because the tar of a Mac adds files of its own, and because the same
// files have to give the same bytes: sorted, owned by nobody in particular and with one time.

const BLOCK = 512;

/** All files in a folder, by their path from there. */
export function filesIn(folder: string, inside = ""): string[] {
  return readdirSync(path.join(folder, inside), { withFileTypes: true })
    .flatMap((entry) => {
      const name = path.posix.join(inside, entry.name);
      if (entry.isDirectory()) return filesIn(folder, name);
      // A link could lead out of the folder it is unpacked to.
      if (!entry.isFile()) throw new Error(`${name} is neither a file nor a folder.`);
      return [name];
    })
    .toSorted();
}

function header(name: string, size: number, mode: number, time: number) {
  // A long name is split at a slash into a part of up to 155 and one of up to 100 letters.
  let [prefix, rest] = ["", name];
  while (Buffer.byteLength(rest) > 100 && rest.includes("/")) {
    const at = rest.indexOf("/");
    prefix = path.posix.join(prefix, rest.slice(0, at));
    rest = rest.slice(at + 1);
  }
  if (Buffer.byteLength(rest) > 100 || Buffer.byteLength(prefix) > 155)
    throw new Error(`${name} is too long for an archive.`);
  const block = Buffer.alloc(BLOCK);
  const octal = (value: number, at: number, length: number) =>
    block.write(`${value.toString(8).padStart(length - 1, "0")}\0`, at, "latin1");
  block.write(rest, 0);
  octal(mode, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(time, 136, 12);
  block.write("        0", 148, "latin1");
  block.write("ustar\u000000root", 257, "latin1");
  block.write("root", 297, "latin1");
  block.write(prefix, 345);
  octal(
    block.reduce((sum, byte) => sum + byte, 0),
    148,
    7,
  );
  return block;
}

/** Put everything in a folder into a .tar.gz, and say how much space it needs unpacked. */
export function pack(folder: string, to: string, time: number) {
  const parts: Buffer[] = [];
  let unpacked = 0;
  for (const name of filesIn(folder)) {
    const file = path.join(folder, name);
    const content = readFileSync(file);
    const mode = lstatSync(file).mode & 0o111 ? 0o755 : 0o644;
    parts.push(header(name, content.length, mode, time), content);
    parts.push(Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK));
    // As disks count it.
    unpacked += Math.ceil(content.length / 4096) * 4096;
  }
  parts.push(Buffer.alloc(2 * BLOCK));
  const archive = gzipSync(Buffer.concat(parts), { level: 9 });
  // The byte that names the system it was packed on.
  archive[9] = 255;
  writeFileSync(to, archive);
  return unpacked;
}

/** The whole content without its compression, to look for something in it. */
export const contentOf = (archive: Uint8Array) => gunzipSync(archive);
