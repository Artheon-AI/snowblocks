// Transfers through the command line, including the names someone else can put on a download.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { shell } from "./shell.mts";
import { workspacePassword } from "./support.mts";
import { seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export async function checkFileCommands(database: Postgres) {
  const store = path.join(database.socket, "attachments");
  const folder = path.join(database.socket, "downloads");
  mkdirSync(store);
  mkdirSync(folder);
  const { running } = await seedTeam(database, "files-code", undefined, {
    SNOWBLOCKS_FILES: store,
  });
  const { run, own } = shell(database, running.url);
  const first = path.join(database.socket, "offer.txt");
  const second = path.join(database.socket, "other");
  const bytes = Buffer.from([255, 0, 65, 12]);
  writeFileSync(first, bytes);
  writeFileSync(second, "Hello");
  const call = (who: string, ...args: string[]) => run([...args, "--as", who, "-w", "North"]);
  async function done(...args: string[]) {
    const { code, output } = await call("alex", ...args);
    assert.equal(code, 0, output);
    return JSON.parse(output) as { records: { id: string }[]; path: string };
  }
  for (const username of ["alex", "cam"]) {
    const signed = await run(["api", "signIn", "--username", username, "--password", "-"], {
      input: workspacePassword,
    });
    assert.equal(signed.code, 0, signed.output);
  }
  await done("record", "add", "company", "name=Lake Works");
  assert.match((await call("alex", "record", "add", "file")).output, /file add/);
  await done("record", "add", "contact", "name=Jana Holm");
  const added = await done(
    ...["file", "add", first, second, "--about", "Lake Works", "--about", "Jana Holm"],
  );
  assert.equal(added.records.length, 2);
  const id = added.records[0]!.id;
  const about = (await call("alex", "record", "show", id)).output;
  assert(about.includes("Lake Works") && about.includes("Jana Holm"), about);
  const raw = path.join(folder, "raw");
  await done("api", "downloadFile", "--id", id, "--to", raw);
  assert.deepEqual(readFileSync(raw), bytes);
  const uploaded = await done("api", "uploadFile", "--path", second);
  assert("upload" in uploaded && typeof uploaded.upload === "string");
  const list = await done("record", "list", "file");
  assert(list.records.some((row) => row.id === id && "size" in row && row.size === bytes.length));
  const got = await call("cam", "file", "get", "offer.txt", "--to", folder);
  assert.equal(got.code, 0, got.output);
  assert.deepEqual(readFileSync(path.join(folder, "offer.txt")), bytes);
  await done("file", "get", "other");
  assert.equal(readFileSync(path.join(own, "other"), "utf8"), "Hello");
  const renamed = path.join(folder, "chosen.txt");
  await done("file", "get", id, "--to", renamed);
  assert.deepEqual(readFileSync(renamed), bytes);
  assert.notEqual((await call("alex", "file", "get", "other", "--to", renamed)).code, 0);
  assert.deepEqual(readFileSync(renamed), bytes);
  symlinkSync(second, path.join(folder, "other"));
  assert.notEqual((await call("alex", "file", "get", "other", "--to", folder)).code, 0);
  for (const [at, name] of ["../other", "/", "...", "..", "..\\other"].entries()) {
    await done("record", "edit", id, `name=${name}`);
    const to = path.join(folder, String(at));
    mkdirSync(to);
    const result = await done("file", "get", id, "--to", to);
    assert.equal(path.dirname(result.path), to);
    assert.deepEqual(readFileSync(result.path), bytes);
    assert.equal(readdirSync(to).length, 1);
  }
  assert.equal(readFileSync(second, "utf8"), "Hello");
  await running.stop();
}
