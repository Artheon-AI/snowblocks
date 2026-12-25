import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Get a file that has exactly this content. One that was downloaded before is checked again. */
export async function download(folder: string, { url, sha256: expected }: Pinned) {
  const file = path.join(folder, `${expected.slice(0, 12)}-${path.basename(url)}`);
  if (existsSync(file) && sha256(readFileSync(file)) === expected) return file;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${String(answer.status)}.`);
  const data = new Uint8Array(await answer.arrayBuffer());
  const found = sha256(data);
  if (found !== expected)
    throw new Error(`${url} has the checksum ${found}, not ${expected}. Nothing was built.`);
  mkdirSync(folder, { recursive: true });
  // Under its name only when it is whole.
  writeFileSync(`${file}.part`, data);
  renameSync(`${file}.part`, file);
  return file;
}
type Pinned = { url: string; sha256: string };
