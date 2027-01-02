import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { readPasted } from "../../apps/web/src/lib/invitation.ts";
import { contacts } from "./contacts.ts";
import { addsFile, readsFile } from "./files.ts";
import { type List, output } from "./finish.ts";
import { imageFile, images } from "./image.ts";
import { address, connect } from "./internet.ts";
import { type Machine, say } from "./machine.ts";
import { hasNext } from "./next.ts";
import { done, type Place, ruled } from "./on-machine.ts";
import { POSTGRES, systems } from "./pins.ts";
import { hasATeam } from "./server.ts";
import { createsTheAccount, instanceStatus } from "./setup.ts";
import { type Account, origin, signIn, until, visit } from "./visit.ts";

// Snowblocks with Docker Compose, on a machine with a Docker of its own that has nothing in it. It
// uses the file as people download it and the commands of docs/compose.md.

const text = readFileSync(path.join(import.meta.dirname, "compose.yaml"), "utf8");
/** What people pull. Ours is replaced by the one that was built. */
const others = [...text.matchAll(/image: ((?:postgres|caddy):\S+)/g)].map(([, name]) => name!);
const ours = "ghcr.io/artheon-ai/snowblocks:latest";

const compose = (machine: Machine, command: string) =>
  ruled(machine, `cd /srv/snowblocks && docker compose ${command} 2>&1`);
const linkCommand = "exec snowblocks snowblocks-server --setup-link";

/**
 * From the Docker of this computer, so that not every run downloads them. One that is there already
 * may be somebody's, so it stays as it is.
 */
async function bring(machine: Machine, name: string) {
  const { platform } = systems[machine.system] as { platform: string };
  const work = mkdtempSync(path.join(tmpdir(), "snowblocks-image-"));
  const file = path.join(work, "image.tar");
  const save = () => say("docker", ["save", "--platform", platform, "--output", file, name]);
  try {
    if ((await save()).status !== 0) {
      const pull = ["pull", "--quiet", "--platform", platform, name];
      const pulled = await say("docker", pull, process.env, 5);
      assert.equal(pulled.status, 0, pulled.output);
      const saved = await save();
      assert.equal(saved.status, 0, saved.output);
    }
    machine.put(file, `/root/${path.basename(work)}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  await ruled(
    machine,
    `cd /root; docker load --quiet --input ${path.basename(work)}; rm ${path.basename(work)}`,
  );
}

/** Everything that pulling and Let's Encrypt would bring from the real internet. */
async function prepares({ machine, from }: Place) {
  await Promise.all([
    connect(machine, { knows: true }),
    ...others.map((name) => bring(machine, name)),
  ]);
  const [release] = (JSON.parse(readFileSync(path.join(output, "versions.json"), "utf8")) as List)
    .versions;
  machine.put(path.join(images, imageFile(release!.version, machine.system)), "/root/image.tar");
  await ruled(
    machine,
    `id=$(docker load --input /root/image.tar | sed -n 's/^Loaded image.*: //p'); rm /root/image.tar
    docker tag "$id" ${ours}
    mkdir -p /srv/snowblocks; cd /srv/snowblocks
    curl -fsSLO ${from("good")}/latest/download/compose.yaml
    # Caddy in its container knows neither the Let's Encrypt of the tests nor who vouches for it.
    # The other one stands in for GitHub, where a newer version is out. Our image has the certificates
    # of the real internet, and finds those of the tests at the same place.
    id=$(docker create ${ours})
    docker cp "$id:/etc/ssl/certs/ca-certificates.crt" - | tar -xO | grep -c 'BEGIN CERT' | grep '...' || exit 1
    docker rm "$id"
    host=$(getent ahostsv4 ${machine.host} | head -n 1 | cut -d ' ' -f 1)
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 \\
      -subj "/CN=For tests" -keyout releases.key -out releases.crt \\
      -addext "subjectAltName=DNS:releases.test" 2>/dev/null
    cat >Releases <<END
releases.test {
  tls /releases.crt /releases.key
  reverse_proxy $host:${new URL(from("update")).port}
}
END
    cat >compose.override.yaml <<'END'
services:
  releases.test:
    image: ${others.find((name) => name.startsWith("caddy"))!}
    volumes:
      - ./Releases:/etc/caddy/Caddyfile:ro
      - ./releases.crt:/releases.crt:ro
      - ./releases.key:/releases.key:ro
  snowblocks:
    environment: { SNOWBLOCKS_RELEASES: "https://releases.test/update" }
    volumes: ["./releases.crt:/etc/ssl/certs/ca-certificates.crt:ro"]
  web:
    extra_hosts: ["acme-v02.api.letsencrypt.org:203.0.113.1"]
    volumes: ["/etc/ssl/certs/ca-certificates.crt:/etc/ssl/certs/ca-certificates.crt:ro"]
END`,
  );
}

const settings = (machine: Machine, lines: string[]) =>
  ruled(
    machine,
    `printf '%s\\n' ${lines.map((one) => `'${one}'`).join(" ")} >/srv/snowblocks/.env`,
  );
const here = "http://127.0.0.1:3001";
const asks = (path: string, headers = "") => `curl -sS --max-time 20 ${headers} ${here}${path}`;

/** Without any setting it is for this machine alone. */
async function onlyHere(machine: Machine) {
  await compose(machine, "up --detach --wait");
  assert.match(await done(machine, asks("/api/readiness")), /setup_required/);
  assert.match(await done(machine, asks("/")), /<div id="root">/);
  const link = await compose(machine, linkCommand);
  assert.equal(readPasted(link)?.link?.address, here, link);
  const outside = await machine.root(
    `ip netns exec internet curl -sS --max-time 5 http://203.0.113.24:3001/api/health 2>&1`,
  );
  assert.notEqual(outside.status, 0, outside.output);
  assert.equal(await ruled(machine, "docker compose ls --quiet"), "snowblocks");
  // Neither root nor able to change itself, and with nothing to look around with.
  const running = "docker inspect --format '{{.State.Pid}}' snowblocks-snowblocks-1";
  const status = await ruled(machine, `cat /proc/$(${running})/status`);
  assert.match(status, /^Uid:\t65532\t65532\t65532\t65532$/m);
  assert.match(status, /^CapEff:\t0+$/m);
  const shell = await machine.root(
    "cd /srv/snowblocks && docker compose exec snowblocks sh -c : 2>&1",
  );
  assert.match(shell.output, /"sh": executable file not found/);
}

/** Only Snowblocks gets to the database, and only to its own. */
async function keepsTheDatabasePrivate(machine: Machine) {
  const sockets = "docker compose exec database cat /proc/net/tcp /proc/net/tcp6 /proc/net/dev";
  const network = await ruled(machine, `cd /srv/snowblocks && ${sockets}`);
  assert.doesNotMatch(network, /^\s*\d+: /m, "It listens on a network");
  assert.doesNotMatch(network, /eth\d/, "It has a network");
  assert.doesNotMatch(await ruled(machine, "ss -Hltn"), /:5432/);
  // Another container beside Snowblocks, and one that was even given the socket.
  const postgres = others.find((name) => name.startsWith("postgres"))!;
  const beside = async (options: string, command: string) => {
    const run = `docker run --rm --entrypoint "" ${options} ${postgres} ${command} 2>&1`;
    return machine.root(run);
  };
  const asPeer = await beside("--network snowblocks_default", "pg_isready -h database -t 5");
  assert.match(asPeer.output, /no response/);
  const given = "--user 65532 --volume snowblocks_socket:/s";
  const own = await beside(given, "psql -h /s -U snowblocks -Atc 'SHOW server_version' snowblocks");
  assert.equal(own.status, 0, own.output);
  // The database moves between the two ways only within one major version.
  assert.equal(own.output.split(".")[0], POSTGRES.split(".")[0]);
  const superuser = await beside(given, "psql -h /s -U postgres -Atc 'SELECT 1' postgres");
  assert.match(superuser.output, /authentication failed/);
  const elsewhere = await beside(given, "psql -h /s -U snowblocks -Atc 'SELECT 1' postgres");
  assert.match(elsewhere.output, /no pg_hba.conf entry/);
  for (const volume of ["socket", "database", "files"]) {
    const folder = await machine.run(`ls /var/lib/docker/volumes/snowblocks_${volume}/_data 2>&1`);
    assert.match(folder.output, /denied/);
  }
}

/** It answers again after its containers, its database and the whole machine were away. */
async function keepsItsData({ machine, from }: Place, ines: Account) {
  await compose(machine, "stop database");
  assert.equal(await instanceStatus(machine), "starting");
  await compose(machine, "up --detach --wait");
  await signIn(machine, ines);
  const { cookies, workspace, file } = await hasATeam({ machine, from }, ines);
  const listed = await contacts(machine, cookies.ines, workspace);
  const recover = "exec -T snowblocks snowblocks-server --go-on-without-files";
  assert.match(await compose(machine, recover), /already belongs/);
  const volume = (script: string) =>
    ruled(
      machine,
      `docker run --rm --network none -v snowblocks_files:/files postgres:17-bookworm sh -ec 'cd /files; ${script}'`,
    );
  const at = String(workspace.workspace_id);
  await volume(`mv .snowblocks .saved; mv ${at} .away`);
  assert.equal((await visit(machine, "/api/readiness")).json()["files"], "empty");
  const no = await machine.root(`cd /srv/snowblocks && docker compose ${recover} 2>&1`);
  assert.notEqual(no.status, 0);
  assert.match(no.output, /Missing here: 1/);
  await volume("test ! -e .snowblocks");
  assert.match(await compose(machine, recover + " --confirm go-on"), /Missing here: 1/);
  await addsFile(machine, cookies.ines, workspace);
  await volume(`cmp .snowblocks .saved; rm .saved; mv .away/* ${at}/; rmdir .away`);
  await readsFile(machine, cookies.ines, workspace, file);

  const ids = () => compose(machine, "ps --quiet --no-trunc");
  const before = await ids();
  await compose(machine, "down");

  // The image arrived before the operator changed the old Compose file.
  await ruled(
    machine,
    `cd /srv/snowblocks && mv compose.yaml new.yaml &&
    sed '/SNOWBLOCKS_FILES:/d; /- files:/d; /^  files:$/d' new.yaml >compose.yaml`,
  );
  await compose(machine, "up --detach --wait");
  assert.deepEqual(await contacts(machine, cookies.ines, workspace), listed);
  const refused = await visit(
    machine,
    `/api/workspaces/${String(workspace.workspace_id)}/files/upload`,
    {
      cookie: cookies.ines,
      body: { offer: "another" },
      upload: workspace,
    },
  );
  assert.equal(refused.json()["error"], "no_file_folder", refused.text);
  const logs = await compose(machine, "logs snowblocks");
  assert.equal(logs.match(/SNOWBLOCKS_FILES: \/files/g)?.length, 1, logs);
  assert.match(logs, /files:\/files/);
  await ruled(machine, "cd /srv/snowblocks && mv new.yaml compose.yaml");
  await compose(machine, "up --detach --wait");
  const replaced = (await ids()).split("\n");
  assert(!replaced.some((id) => before.includes(id)), "It kept a container");
  await signIn(machine, ines);
  assert.deepEqual(await contacts(machine, cookies.ines, workspace), listed);
  await readsFile(machine, cookies.ines, workspace, file);

  await machine.restart();
  const answers = `[ "$(${asks("/api/readiness")} 2>/dev/null | grep -c claimed)" = 1 ]`;
  await ruled(machine, until(answers));
  await signIn(machine, ines);
}

/** An administrator hears of a newer version. The commands for it are theirs, not the server's. */
async function saysWhatIsNew(machine: Machine, ines: Account) {
  const { cookie } = await signIn(machine, ines);
  const me = (await visit(machine, "/api/readiness", { cookie })).json();
  const body = { actor: { instance_id: ines.instance_id, account_id: me["account_id"] } };
  // A release is tried before there is a version after it.
  if (hasNext()) {
    const looked = await visit(machine, "/api/version/check", { cookie, body });
    assert.equal(looked.status, 200, looked.text);
    const { updated_by, newest, notice } = looked.json();
    const { version } = newest as { version: string };
    assert.deepEqual([updated_by, notice], ["compose", `available ${version}`]);
  }
  const update = await visit(machine, "/api/version/update", { cookie, body });
  assert.deepEqual([update.status, update.json()["error"]], [409, "no_updater"], update.text);
}

const crm = "crm.example.test";
/** The proxies of docs/compose.md: one on the machine, and one in a container of its own. */
async function behindAProxy(machine: Machine) {
  // Before the change, because only then the web server belongs to it and leaves its ports.
  await compose(machine, "down");
  await settings(machine, [`SNOWBLOCKS_PUBLIC_ORIGIN=https://${crm}`]);
  await compose(machine, "up --detach --wait");
  assert.doesNotMatch(await ruled(machine, "ss -Hltn"), /:443\b/);
  const caddy = others.find((name) => name.startsWith("caddy"))!;
  const start = (options: string, to: string) =>
    `docker run --detach --name proxy ${options} \\
      ${caddy} caddy reverse-proxy --internal-certs --from ${crm} --to ${to}`;
  const asked = `curl -sSk --max-time 10 --resolve ${crm}:443:127.0.0.1 https://${crm}`;
  for (const how of [
    start("--network host", "127.0.0.1:3001"),
    start("--network snowblocks_default --publish 443:443", "snowblocks:3001"),
  ]) {
    await ruled(machine, how);
    try {
      await ruled(machine, until(`${asked}/api/readiness 2>/dev/null | grep -q claimed`));
      const answer = await ruled(
        machine,
        `${asked}/api/address/certificate?domain=${crm} -o /dev/null -w '%{http_code}'`,
      );
      assert.equal(answer, "404", "It tells strangers what it takes");
    } finally {
      await ruled(machine, "docker rm --force proxy");
    }
  }
  const another = await done(machine, asks("/api/health", "--header 'Host: other.example.test'"));
  assert.match(another, /isn't set up for this address/);
}

/** From a Docker that has nothing in it to somebody who signs in again after it was off. */
export async function runsWithCompose(place: Place) {
  const { machine } = place;
  await prepares(place);
  await onlyHere(machine);
  await keepsTheDatabasePrivate(machine);

  // Now for others, who come straight to this machine.
  await settings(machine, [`SNOWBLOCKS_PUBLIC_ORIGIN=${origin}`, "COMPOSE_PROFILES=direct"]);
  await compose(machine, "up --detach --wait");
  const reached = `ip netns exec internet curl -sS --max-time 10 ${origin}/api/health 2>/dev/null`;
  await ruled(machine, until(`${reached} | grep -q ok`));
  const ines = await createsTheAccount(machine, await compose(machine, linkCommand));
  const closed = await machine.root(`cd /srv/snowblocks && docker compose ${linkCommand} 2>&1`);
  assert.match(closed.output, /already been claimed/);
  // Caddy asks about each domain that somebody adds in the app, and nobody else gets an answer.
  const question = (name: string) => `/api/address/certificate?domain=${name}`;
  const caddyAsks = (name: string) =>
    machine.root(
      `cd /srv/snowblocks && docker compose exec web wget -qO- 'http://127.0.0.1:2000${question(name)}' 2>&1`,
    );
  const own = await caddyAsks(address);
  assert.equal(own.status, 0, own.output);
  assert.match((await caddyAsks(crm)).output, /404 Not Found/);
  assert.equal((await visit(machine, question(address))).status, 404);
  await saysWhatIsNew(machine, ines);
  await keepsItsData(place, ines);
  await behindAProxy(machine);
}
