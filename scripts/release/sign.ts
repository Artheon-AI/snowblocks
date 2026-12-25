import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
} from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// Signs with the key for tests, in the format of Minisign, which can check it. Everybody can make
// this key from the line below, so it proves nothing. A real key never comes near this file.

const prehash = (data: Uint8Array) => createHash("blake2b512").update(data).digest();

/** A key made from 32 bytes, for tests. Its public half is as Minisign writes it. */
export function keyFrom(seed: Uint8Array) {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const secret = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const raw = createPublicKey(secret).export({ format: "der", type: "spki" }).subarray(-32);
  const id = createHash("sha256").update(raw).digest().subarray(0, 8);
  return {
    key: Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64"),
    /** The text of a file NAME.minisig beside the file NAME. */
    sign: (data: Uint8Array, comment: string) => {
      const signature = signBytes(null, prehash(data), secret);
      const whole = signBytes(null, Buffer.concat([signature, Buffer.from(comment)]), secret);
      return [
        "untrusted comment: signed with a Snowblocks key for tests",
        Buffer.concat([Buffer.from("ED"), id, signature]).toString("base64"),
        `trusted comment: ${comment}`,
        whole.toString("base64"),
        "",
      ].join("\n");
    },
  };
}

const known = keyFrom(
  createHash("sha256")
    .update("Snowblocks key for tests. Nothing that it signs is published.")
    .digest(),
);
/** The public half. The same text is in crates/release/src/lib.rs. */
export const testKey = known.key;
export const signForTests = known.sign;

/** Whether a signature is by this public key, whichever that is, and for exactly this data. */
export function isSignedBy(key: string, data: Uint8Array, signature: string) {
  const [, first = "", said = "", last = ""] = signature.split("\n");
  const [trusted, made] = [Buffer.from(key, "base64"), Buffer.from(first, "base64")];
  if (trusted.length !== 42 || made.length !== 74 || made.toString("latin1", 0, 2) !== "ED")
    return false;
  if (!trusted.subarray(2, 10).equals(made.subarray(2, 10))) return false;
  const spki = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    trusted.subarray(10),
  ]);
  const publicKey = createPublicKey({ key: spki, format: "der", type: "spki" });
  const comment = Buffer.from(said.replace(/^trusted comment: /, ""));
  return (
    verifyBytes(null, prehash(data), publicKey, made.subarray(10)) &&
    verifyBytes(
      null,
      Buffer.concat([made.subarray(10), comment]),
      publicKey,
      Buffer.from(last, "base64"),
    )
  );
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("Name the files to sign with the key for tests. It is good for tests only.");
    process.exit(1);
  }
  for (const file of files)
    writeFileSync(`${file}.minisig`, signForTests(readFileSync(file), path.basename(file)));
}
