import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { download } from "./download.ts";
import type { Machine } from "./machine.ts";
import { done, line, type Place, ruled } from "./on-machine.ts";
import { systems } from "./pins.ts";
import { command, server } from "./server.ts";
import { createsTheAccount, refuses, setup, works } from "./setup.ts";
import { comeBy, shown, signIn } from "./visit.ts";

// Reaching a server through Tailscale, with a stand-in for its command line. The stand-in answers
// in the words of the real one, takes only the calls that stay inside a network, and writes down
// every call. No check here ever talks to a real Tailscale.

const network = "fern-otter.ts.net";
const first = `mini.${network}`;
/** In the range that Tailscale gives its machines. On a Mac nobody is there. */
const own = "100.101.102.103";
const nobody = "0.0.0.1";

/**
 * Its state is in files: `status` is how it is, or missing if it does not run. `routes` has a line
 * for each route, with its port, path, target and the name that the machine had then. `open` has
 * the ports that Funnel opens. `ran` is run after a route changed.
 */
const standIn = (state: string) => `#!/bin/sh
cd ${state} || exit 1
echo "$*" >>calls
no() { echo "$1" >&2; exit 1; }
name=$(cat name)
[ -e status ] || no "failed to connect to local Tailscale service; is Tailscale running?"
case "$*" in
  "status --json") cat status; exit ;;
  "serve status --json")
    awk -v name="$name" '
      function add(list, one) { return list (list == "" ? "" : ",") one }
      FILENAME == "routes" {
        host = $4 ":" $1; tcp[$1] = 1
        kind = $3 ~ /^http/ ? "Proxy" : "Path"
        web[host] = add(web[host], "\\"" $2 "\\":{\\"" kind "\\":\\"" $3 "\\"}")
      }
      FILENAME == "open" { funnel = add(funnel, "\\"" name ":" $1 "\\":true") }
      END {
        for (port in tcp) ports = add(ports, "\\"" port "\\":{\\"HTTPS\\":true}")
        for (host in web) hosts = add(hosts, "\\"" host "\\":{\\"Handlers\\":{" web[host] "}}")
        if (ports != "") all = "\\"TCP\\":{" ports "},\\"Web\\":{" hosts "}"
        if (funnel != "") all = add(all, "\\"AllowFunnel\\":{" funnel "}")
        print "{" all "}"
      }' routes open
    exit ;;
  "serve --bg --yes --https="*" --set-path=/ http://127.0.0.1:"*) port=\${4#--https=}; target=$6 ;;
  "serve --yes --https="*" --set-path=/ off") port=\${3#--https=}; target= ;;
  *) no "The stand-in for Tailscale refuses this: $*" ;;
esac
# Like the real one, it replaces what is there without a word, and only under its name now.
grep -v "^$port / .* $name\\$" routes >after
if [ -n "$target" ]; then
  echo "$port / $target $name" >>after
elif cmp -s after routes; then
  no "error: failed to remove web serve: handler does not exist"
fi
# Whoever owns the file goes on owning it.
cat after >routes
[ ! -e ran ] || sh ./ran
`;

/** Everything it was asked, but for looking. */
const looks = /^(status|serve status) --json$/;
const changesRoute =
  /^serve (--bg )?--yes --https=\d+ --set-path=\/ (http:\/\/127\.0\.0\.1:\d+|off)$/;

export type StandIn = Awaited<ReturnType<typeof standsIn>>;
/** Put it where setup looks for it. It is not there until `install`. */
export async function standsIn(machine: Machine) {
  const mac = machine.name === "mac";
  const state = mac ? `${machine.work}/tailscale` : "/srv/tailscale";
  const program = mac ? `${machine.work}/bin/tailscale` : "/usr/bin/tailscale";
  const act = (script: string) => (mac ? done(machine, script) : ruled(machine, script));
  const put = (file: string, text: string) =>
    act(`cat >${file} <<'END_OF_FILE'\n${text}\nEND_OF_FILE`);
  await act(`mkdir -p ${state} ${path.dirname(program)}; cd ${state}
    : >routes; : >open; : >calls; chmod 666 calls; echo ${first} >name`);
  const tailscale = {
    state,
    program,
    act,
    put,
    async install() {
      await put(program, standIn(state));
      await act(`chmod 755 ${program}`);
    },
    remove: () => act(`rm ${program}`),
    /** How it is. It runs and has everything, but for what is given. */
    async is(but: { state?: string; name?: string; domains?: null } = {}) {
      const name = but.name ?? first;
      const status = {
        ...{ Version: "1.104.1", BackendState: but.state ?? "Running" },
        Self: { DNSName: `${name}.`, TailscaleIPs: [mac ? nobody : own], Online: true },
        CertDomains: but.domains === null ? null : [name],
      };
      await put(`${state}/status`, JSON.stringify(status));
      await put(`${state}/name`, name);
    },
    stop: () => act(`rm -f ${state}/status`),
    /** As if somebody had made these themselves. */
    async has(...routes: string[]) {
      await put(`${state}/routes`, routes.map((route) => `${route} ${first}`).join("\n"));
      await act(`cd ${state}; sed -i.bak '/^$/d' routes; rm routes.bak; [ ! -e ran ] || sh ./ran`);
    },
    routes: () => act(`sort ${state}/routes`),
    calls: async () => (await act(`cat ${state}/calls`)).split("\n").filter(Boolean),
    async changed() {
      return (await tailscale.calls()).filter((call) => !looks.test(call));
    },
  };
  return tailscale;
}

const refused = (place: Place, options: string, error: string, why: RegExp) =>
  refuses(place, `${options} --yes`, error, why);

/** Every part that can be missing, before setup changes anything. */
export async function namesWhatTailscaleLacks(place: Place, tailscale: StandIn, port: number) {
  const mac = place.machine.name === "mac";
  const through = `--connect tailscale --port ${String(port)}`;
  const says = (error: string, why: RegExp) => refused(place, through, error, why);
  await says("tailscale_missing", /tailscale\.com\/download/);
  await tailscale.install();
  // The real one of this computer is never meant.
  if (mac) assert.equal(await done(place.machine, "command -v tailscale"), tailscale.program);
  await tailscale.stop();
  await says(
    "tailscale_stopped",
    mac ? /Open the Tailscale app\..* once somebody logs in/ : /systemctl start tailscaled/,
  );
  await tailscale.is({ state: "Stopped" });
  await says("tailscale_stopped", mac ? /app and connect/ : /sudo tailscale up/);
  await tailscale.is({ state: "NeedsLogin" });
  await says("tailscale_signed_out", mac ? /app and sign in/ : /sudo tailscale up/);
  await tailscale.is({ state: "NeedsMachineAuth" });
  await says("tailscale_not_approved", /admin\/machines/);
  await tailscale.is({ domains: null });
  await says("tailscale_without_https", /MagicDNS and HTTPS Certificates .*admin\/dns/);

  await tailscale.is();
  for (const [route, why] of [
    [
      "443 / http://127.0.0.1:9999",
      /leads to http:\/\/127\.0\.0\.1:9999\. .*--tailscale-port 8443/,
    ],
    ["443 /notes http://127.0.0.1:9999", /Setup never replaces that/],
    ["443 / /srv/files", /Setup never replaces that/],
  ] as const) {
    await tailscale.has(route);
    await says("route_in_use", why);
    assert.equal(await tailscale.routes(), `${route} ${first}`);
  }
  await tailscale.has();
  await tailscale.act(`echo 443 >${tailscale.state}/open`);
  await says("route_is_public", /to the internet with Funnel\. .*--tailscale-port 8443/);
  await tailscale.act(`: >${tailscale.state}/open`);
  await refused(place, "--connect local --tailscale-port 8443", "usage", /only with/);
  assert.deepEqual(await tailscale.changed(), [], "Setup changed Tailscale and then refused");
}

/** The answer that the question marks. Nobody gives it. */
async function marks({ machine, from }: Place, port: number) {
  const { output } = await machine.terminal(
    setup(from, `--port ${String(port)}`),
    [["Only from this machine", "\u0003"]],
    "script",
  );
  const marked = /^ {2}> (.*)$/m.exec(shown(output))?.[1];
  assert(marked, shown(output));
  return marked;
}
/** Tailscale is the first choice only on a machine that stays where it is, and where it works. */
export async function marksWhatFits(place: Place, tailscale: StandIn, port: number) {
  const { machine } = place;
  if (machine.name === "mac") {
    const isLaptop = /InternalBattery/.test(await done(machine, "pmset -g batt"));
    const fits = isLaptop ? "Only from this machine" : "Through Tailscale";
    assert.equal(await marks(place, port), fits);
    return;
  }
  assert.equal(await marks(place, port), "Through Tailscale");
  // Somebody uses its place, or it is not signed in.
  await tailscale.has("443 / http://127.0.0.1:9999");
  assert.equal(await marks(place, port), "Directly to this server");
  await tailscale.has();
  await tailscale.is({ state: "NeedsLogin" });
  assert.equal(await marks(place, port), "Directly to this server");
  await tailscale.is();
  const supplies = "/sys/class/power_supply";
  await ruled(
    machine,
    `mount -t tmpfs tmpfs ${supplies}; mkdir ${supplies}/BAT0; echo Battery >${supplies}/BAT0/type`,
  );
  assert.equal(await marks(place, port), "Only from this machine");
  await ruled(machine, `umount ${supplies}`);
}

/** What somebody else serves on the same machine. */
const neighbour = "9443 / http://127.0.0.1:9999";
const theirs = `${neighbour} ${first}`;
const status = (place: Place, code = 0) => server(place, "status", { user: "person", code });

/** It is served at the name of the machine, beside a route of somebody else. */
export async function servesThroughTailscale(
  place: Place,
  tailscale: StandIn,
  { port, reachable }: { port: number; reachable: boolean },
) {
  const { machine } = place;
  const mac = machine.name === "mac";
  const target = `http://127.0.0.1:${String(port)}`;
  await tailscale.has(neighbour);
  const talk = await machine.terminal(
    setup(place.from, `--connect tailscale --port ${String(port)}`),
    [["Continue? [Y/n]", ""]],
    "script",
  );
  const said = shown(talk.output);
  assert.equal(talk.status, 0, said);
  assert.match(said, new RegExp(`Tailscale will lead https://${first} to it\\. Only devices in`));
  // Before anybody agrees, and only where it is so.
  const [before = "", after = ""] = said.split("Continue?");
  assert.equal(/starts only after\s+somebody logs in/.test(before), mac, said);
  assert.match(after, /It opens only on devices in your Tailscale network\./);
  assert.equal(/cannot open .* itself yet/.test(after), !reachable, said);
  const link = /https:\S+\/setup#\S+/.exec(after)?.[0];
  assert(link?.startsWith(`https://${first}/setup#`), said);
  const ours = `443 / ${target} ${first}`;
  assert.equal(await tailscale.routes(), `${ours}\n${theirs}`);

  const again = await works(place, "--yes");
  assert.deepEqual(
    [again.address, again.reachable, again.tailscale_starts_after_login],
    [`https://${first}`, reachable, mac],
  );
  assert.equal((await tailscale.changed()).length, 1, "It made its route again");
  const well = await status(place);
  assert.equal(well.address, `https://${first}`);
  const services = well.services?.map(({ name }) => name);
  assert.deepEqual(services, ["database", "snowblocks"], "It needs no web server");
  return again.link!;
}

/** What others do to Tailscale later. */
export async function followsTailscale(place: Place, tailscale: StandIn, port: number) {
  const target = `http://127.0.0.1:${String(port)}`;
  const ours = `443 / ${target} ${first}`;
  const wrong = async (error: string, next: string | undefined) => {
    const answer = await status(place, 1);
    assert.deepEqual([answer.error, answer.next_command], [error, next], answer.said);
    return answer;
  };
  await tailscale.has(neighbour);
  await wrong("route_missing", "snowblocks setup");
  await works(place, "--yes");
  assert.equal(await tailscale.routes(), `${ours}\n${theirs}`);
  await tailscale.stop();
  const stopped = await wrong("tailscale_stopped", undefined);
  assert.doesNotMatch(stopped.next, /setup/);
  await tailscale.is();
  // Somebody took the place for something else. It is theirs now.
  await tailscale.has("443 / http://127.0.0.1:9999");
  await wrong("route_in_use", "snowblocks setup");
  await refused(place, "", "route_in_use", /Setup never replaces that/);
  // Another port of the same name leaves that alone.
  const moved = await works(place, "--tailscale-port 8443 --yes");
  assert.equal(moved.address, `https://${first}:8443`);
  const there = `443 / http://127.0.0.1:9999 ${first}`;
  assert.equal(await tailscale.routes(), `${there}\n8443 / ${target} ${first}`);

  // The machine got another name. What it had before is of no use, and in nobody's way.
  const second = `studio.${network}`;
  await tailscale.is({ name: second });
  await wrong("tailscale_renamed", "snowblocks setup");
  for (let times = 0; times < 2; times++)
    assert.equal((await works(place, "--yes")).address, `https://${second}:8443`);
  assert.match(await tailscale.routes(), new RegExp(`8443 / ${target} ${second}`));
  await tailscale.is();
  await works(place, "--yes");

  // Another way to connect takes our route away, and only ours.
  await works(place, "--connect local --yes");
  const left = (await tailscale.routes()).split("\n").filter((one) => one.endsWith(first));
  assert.deepEqual(left, [there]);
  await tailscale.has(neighbour);
  await works(place, "--connect tailscale --tailscale-port 443 --yes");
  assert.equal(await tailscale.routes(), `${ours}\n${theirs}`);
}

/** Removing the server removes our route, or says how if Tailscale does not answer. */
export async function leavesTailscale(place: Place, tailscale: StandIn, port: number) {
  const gone = await server(place, "uninstall --yes");
  assert.deepEqual([gone.left_route, await tailscale.routes()], [null, theirs], gone.said);
  await works(place, `--connect tailscale --port ${String(port)} --yes`);
  await tailscale.stop();
  const text = await place.machine.terminal(command("uninstall"), [["[Y/n]", "y"]], "script");
  assert.equal(text.status, 0, text.output);
  assert.match(
    shown(text.output),
    /it still leads here\.[^]* {2}(sudo )?tailscale serve --https=443 --set-path=\/ off\n/,
  );
  await tailscale.is();
  assert.match(await tailscale.routes(), /^443 /);
  await tailscale.act(`${tailscale.program} serve --yes --https=443 --set-path=/ off`);
  // Nothing that it was ever asked opens something to the internet or changes the machine.
  for (const call of await tailscale.changed()) assert.match(call, changesRoute);
}

/**
 * The network itself: another device, and this machine at its address in it. Caddy does what
 * Tailscale does with a route, and nobody but the device can get there.
 */
async function joins(machine: Machine, tailscale: StandIn) {
  const { state } = tailscale;
  const folder = path.resolve("target/release-files/downloads");
  machine.put(await download(folder, systems[machine.system].caddy), `${state}/caddy.tar.gz`);
  const work = mkdtempSync(path.join(path.resolve("target"), "tailnet-"));
  const ran = `[ -s routes ] || exec systemctl stop tailnet
{
  printf '{\\n\\tadmin off\\n\\tauto_https off\\n}\\n'
  while read -r port at target name; do
    printf 'https://%s:%s {\\n\\tbind ${own}\\n\\ttls ${state}/tls.crt ${state}/tls.key\\n' "$name" "$port"
    printf '\\treverse_proxy %s\\n}\\n' "$target"
  done <routes
} >Caddyfile
systemctl restart tailnet
tries=0
until ss -Hltn | grep -q ${own}; do
  tries=$((tries + 1)); [ $tries -lt 50 ] || exit 1; sleep 0.1
done
`;
  const unit = `[Unit]
StartLimitIntervalSec=0
[Service]
Environment=HOME=${state}
ExecStart=${state}/caddy run --config ${state}/Caddyfile
`;
  try {
    for (const [name, text, place] of [
      ["ran", ran, `${state}/ran`],
      ["unit", unit, "/etc/systemd/system/tailnet.service"],
    ] as const) {
      writeFileSync(path.join(work, name), text);
      machine.put(path.join(work, name), place);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  await ruled(
    machine,
    `set -e; cd ${state}; tar -xzf caddy.tar.gz caddy; chmod 755 caddy
    ip netns add device
    ip link add tailscale0 type veth peer name eth0 netns device
    ip address add ${own}/10 dev tailscale0; ip link set tailscale0 up
    ip -n device address add 100.64.0.9/10 dev eth0
    ip -n device link set eth0 up; ip -n device link set lo up
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 \\
      -subj "/CN=For tests" -keyout tls.key -out tls.crt -addext basicConstraints=critical,CA:TRUE \\
      -addext "subjectAltName=DNS:*.${network}" 2>/dev/null
    cp tls.crt /usr/local/share/ca-certificates/tailnet.crt; update-ca-certificates >/dev/null 2>&1
    systemctl daemon-reload`,
  );
  comeBy(machine, {
    origin: `https://${first}`,
    through: "ip netns exec device",
    options: `--resolve ${first}:443:${own}`,
    run: machine.root,
    work: "/run",
  });
}

/** On Linux all of it is there but Tailscale itself: a second device creates the account. */
export async function reachesThroughTailscale(place: Place) {
  const { machine, from } = place;
  await done(machine, line(from, "good"), "script");
  await done(machine, line(from, "good"), "person");
  const tailscale = await standsIn(machine);
  await namesWhatTailscaleLacks(place, tailscale, 3001);
  await marksWhatFits(place, tailscale, 3001);
  await joins(machine, tailscale);
  const link = await servesThroughTailscale(place, tailscale, { port: 3001, reachable: true });
  const ines = await createsTheAccount(machine, link);
  // Only its network leads to it, and there is no other web server.
  const ports = await ruled(machine, "ss -Hltnp");
  const open = ports.split("\n").filter((one) => !/ (127\.0\.0\.\d+|\[::1\]):/.test(one));
  assert(
    open.every((one) => one.includes(` ${own}:`)),
    ports,
  );
  assert.match(ports, / 127\.0\.0\.1:3001 .*snowblocks-serv/);
  const unit = "systemctl show -P LoadState snowblocks-web";
  assert.equal(await ruled(machine, unit), "not-found");
  await followsTailscale(place, tailscale, 3001);
  await signIn(machine, ines);
  await leavesTailscale(place, tailscale, 3001);
  await ruled(machine, "test ! -e /etc/snowblocks");
}
