// Photos of people and pictures of workspaces against a real instance: with the commands, and as a
// request that someone makes themselves. A file here comes from whoever has an account.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { photo, png, where } from "./picture-files.mts";
import { released, shell, type Problem } from "./shell.mts";
import { post, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Loaded = { type: string; image: string };
type Workspaces = { workspaces: { name: string; workspace_id: string; picture: string | null }[] };
type Members = { members: { username: string; membership_id: string; photo: string | null }[] };

const most = 5 * 1024 * 1024;
const refused = (error: string) => ({ error });

export async function checkPictures(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "pictures-code");
  const { url } = running;
  const { run, inTerminal, own } = shell(database, url);
  const files = path.join(database.socket, "files");
  mkdirSync(files);
  function file(name: string, content: Buffer | string) {
    writeFileSync(path.join(files, name), content);
    return path.join(files, name);
  }
  async function done<Answer>(who: string, ...args: string[]) {
    const { code, output } = await run([...args, "--as", who]);
    assert.equal(code, 0, output);
    return JSON.parse(output) as Answer;
  }
  async function fails(code: 1 | 2, error: string, who: string, ...args: string[]) {
    const result = await run([...args, "--as", who]);
    const problem = JSON.parse(result.output) as Problem;
    assert.deepEqual([result.code, problem.error], [code, error], result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const everyone = ["alex", "bea", "cam", "dev", "guest", "operator"];
  for (const username of everyone) {
    const args = ["api", "signIn", "--username", username, "--password", "-"];
    assert.equal((await run(args, { input: workspacePassword })).code, 0);
  }
  const person = (username: string) => signIn(url, instance_id, username);
  const [alex, bea, cam, dev, operator] = [
    ...(await Promise.all(["alex", "bea", "cam", "dev", "operator"].map(person))),
  ] as [Person, Person, Person, Person, Person];
  const load = (who: Person, id: string) => post(url, `pictures/${id}`, who.actor, who.cookie);
  const picture = async (who: string) =>
    (await done<Workspaces>(who, "workspace", "list")).workspaces.find((w) => w.name === "North")!
      .picture;
  const photoOf = async (username: string, seenBy: string) =>
    (await done<Members>(seenBy, "member", "list", "-w", "North")).members.find(
      (member) => member.username === username,
    )!.photo;

  // A photo from a telephone. What is served is a small square, and says nothing about the place.
  const portrait = file("portrait.jpg", photo());
  assert(readFileSync(portrait).includes(where));
  assert.equal(await photoOf("cam", "alex"), null);
  const set = await done<{ photo: string; removed: boolean }>("cam", "account", "photo", portrait);
  assert.equal(set.removed, false);
  assert.equal(await photoOf("cam", "alex"), set.photo);
  const served = JSON.parse(await expect(await load(alex, set.photo), 200)) as Loaded;
  const bytes = Buffer.from(served.image, "base64");
  assert.equal(served.type, "image/jpeg");
  assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  for (const trace of [where, "GPS", "Exif", "camera"]) assert(!bytes.includes(trace), trace);
  assert(!bytes.equals(readFileSync(portrait)), "The original is served");
  // Nor is it anywhere in the database.
  assert(!database.dump().includes(Buffer.from(where).toString("hex")));

  // The record of what was run has the name of the file and not the file.
  const record = readFileSync(path.join(own, ".data/snowblocks/record.jsonl"), "utf8");
  assert(!record.includes(readFileSync(portrait).toString("base64").slice(0, 40)));

  // A workspace gets its picture from whoever manages it, and every member sees it.
  const logo = file("logo.png", png(300, 200, [20, 90, 160]));
  await fails(1, "forbidden", "cam", "workspace", "picture", logo, "-w", "North");
  await fails(1, "forbidden", "cam", "workspace", "picture", "--remove", "-w", "North");
  await fails(1, "forbidden", "bea", "workspace", "picture", logo, "-w", "South");
  await done("dev", "workspace", "picture", logo, "-w", "North");
  const first = (await picture("cam"))!;
  assert.equal(await picture("alex"), first);
  const text = async (who: string, ...args: string[]) =>
    (await inTerminal([...args, "--as", who])).code;
  assert.equal(await text("cam", "workspace", "list"), 0);

  // Whoever does not belong there cannot load either by its address. It says the same of a picture
  // that never was. An Editor and a Viewer see the photos of whoever they work with.
  const missing = refused("picture_unavailable");
  await expect(await load(cam, first), 200);
  for (const id of [first, set.photo, crypto.randomUUID(), "x"])
    await expect(await load(operator, id), 404, missing);
  await expect(await load(bea, first), 404, missing);
  const boss = (await done<{ photo: string }>("alex", "account", "photo", logo)).photo;
  await expect(await load(dev, boss), 200);
  for (const colleague of [cam, bea]) await expect(await load(colleague, boss), 200);
  await expect(await load(operator, boss), 404, missing);
  assert.equal((await fetch(`${url}/api/pictures/${first}`)).status, 405);
  await expect(await post(url, `pictures/${first}`, cam.actor), 401);
  // With the session of someone else.
  await expect(await post(url, `pictures/${first}`, cam.actor, bea.cookie), 401);

  // What is no image is refused by the command, and by the instance when nobody asked it before.
  const refusals: [string, Buffer | string, string][] = [
    ["notes.txt", "These are my notes.", "invalid_picture"],
    ["empty.png", "", "invalid_picture"],
    ["drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>', "invalid_picture"],
    ["half.jpg", photo().subarray(0, 400), "invalid_picture"],
    ["huge.png", png(30_000, 30_000, [0, 0, 0], false), "picture_too_many_pixels"],
  ];
  // Six in a minute is what one person may send, so they take turns.
  const turns = ["bea", "guest"];
  for (const [index, [name, content, error]] of refusals.entries())
    await fails(1, error, turns[index % 2]!, "account", "photo", file(name, content));
  const large = Buffer.concat([png(9, 9, [1, 2, 3]), Buffer.alloc(most)]);
  await fails(2, "picture_too_large", "bea", "account", "photo", file("large.png", large));
  await fails(2, "unreadable_file", "bea", "account", "photo", path.join(files, "gone.png"));
  await fails(2, "usage", "bea", "account", "photo");
  await fails(2, "usage", "bea", "account", "photo", logo, "--remove");
  const send = (who: Person, image: string) =>
    post(url, "account/photo", { actor: who.actor, image }, who.cookie);
  await expect(await send(dev, large.toString("base64")), 413, refused("picture_too_large"));
  // Far more than that, which the instance does not keep while it comes.
  const flood = "A".repeat(4 * most);
  await expect(await send(dev, flood), 413, refused("picture_too_large"));
  await expect(await send(dev, "no base64"), 422, refused("invalid_picture"));
  assert.equal((await done<{ photo: string | null }>("bea", "account", "show")).photo, null);
  await expect(await fetch(url + "/api/health"), 200);

  // Nobody can keep the instance busy with images.
  const answers = new Set<number>();
  for (let tries = 0; tries < 20 && !answers.has(429); tries++)
    answers.add((await send(dev, "no base64")).status);
  assert.deepEqual([...answers], [422, 429]);

  // Two managers choose one at the same moment. The one who comes later has not seen the other.
  const north = await alex.enter("North");
  const change = { workspace: north.context, image: readFileSync(portrait).toString("base64") };
  await expect(await north.send("picture", { ...change, from: first }), 204);
  await expect(await north.send("picture", { ...change, from: first }), 204);
  const other = { ...change, image: readFileSync(logo).toString("base64") };
  await expect(await north.send("picture", { ...other, from: first }), 409, {
    ...refused("picture_changed"),
  });
  await expect(await load(cam, first), 404, missing);

  // Access that ends takes the pictures with it, also from who still has the address.
  const second = (await picture("cam"))!;
  await expect(await load(cam, second), 200);
  const { members } = await done<Members>("alex", "member", "list", "-w", "North");
  assert(members.some(({ username }) => username === "cam"));
  await done("alex", "member", "remove", "cam", "-w", "North", "--confirm", "cam");
  await expect(await load(cam, second), 404, missing);
  await expect(await load(dev, set.photo), 404, missing);
  await expect(await load(cam, set.photo), 200);

  // Without a picture everything is as before. Doing it again changes nothing.
  for (const _ of [1, 2]) {
    await done("alex", "workspace", "picture", "--remove", "-w", "North");
    await done("cam", "account", "photo", "--remove");
  }
  assert.equal(await picture("alex"), null);
  assert.equal((await done<{ photo: string | null }>("cam", "account", "show")).photo, null);
  await expect(await load(alex, second), 404, missing);
  await expect(await load(cam, set.photo), 404, missing);
  assert.equal(database.sql("SELECT count(*) FROM pictures").trim(), "1");

  // The program that people install has the same commands.
  const help = await run(["account", "photo", "--help"], { program: released });
  assert.match(help.output, /PNG, JPEG or WebP image of up to 5 MB/);
  await running.stop();
}

type Person = Awaited<ReturnType<typeof signIn>>;
