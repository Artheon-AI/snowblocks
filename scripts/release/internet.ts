import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { download } from "./download.ts";
import type { Machine } from "./machine.ts";
import { pebbles, systems } from "./pins.ts";

// What a rented server has and a container has not: a public address, and an internet that knows
// it. The internet is a second network inside the same container. In it, Pebble stands in for
// Let's Encrypt. It is made by the same people, checks an address by connecting to it, and has the
// profile for an IP address. Nothing here ever asks the real one.

/** Of a network that is reserved for examples. */
export const address = "203.0.113.24";
const home = "/usr/local/lib/internet";

const start = `#!/bin/sh
set -e
cd ${home}
ip netns add internet
ip link add net0 type veth peer name net1 netns internet
ip address add ${address}/24 dev net0
ip link set net0 up
ip -n internet address add 203.0.113.1/24 dev net1
ip -n internet link set net1 up
ip -n internet link set lo up
# The one address that setup looks for, to see from where it would go there.
[ ! -e knows-its-address ] || ip route add 192.0.2.0/24 dev net0
echo '203.0.113.1 acme-v02.api.letsencrypt.org checkip.amazonaws.com' >>/etc/hosts
export PEBBLE_VA_NOSLEEP=1 PEBBLE_WFE_NONCEREJECT=0 HOME=${home}
ip netns exec internet ./pebble -config pebble.json >pebble.log 2>&1 &
ip netns exec internet ./caddy run --config Caddyfile >caddy.log 2>&1 &
tries=0
until root=$(ip netns exec internet ./get https://127.0.0.1:15000/roots/0 2>/dev/null); do
  tries=$((tries + 1)); [ $tries -lt 100 ] || exit 1; sleep 0.1
done
# It has another one after each start. The certificates of the last one stay valid.
echo "$root" >/usr/local/share/ca-certificates/pebble-$(date +%s).crt
update-ca-certificates >/dev/null 2>&1
`;
/** With whatever the machine has. */
const get = `#!/bin/sh
if command -v curl >/dev/null; then exec curl -fsSk "$1"; else exec wget -qO- --no-check-certificate "$1"; fi
`;
const unit = `[Unit]
Description=The internet around this server
After=network.target
Before=network-online.target snowblocks-web.service

[Service]
Type=oneshot
RemainAfterExit=yes
KillMode=control-group
ExecStart=/bin/sh ${home}/start

[Install]
WantedBy=multi-user.target
`;
const caddyfile = `{
	admin off
	auto_https off
}
:443 {
	tls ${home}/tls.crt ${home}/tls.key
	@address host checkip.amazonaws.com
	handle @address {
		respond "{remote_host}"
	}
	handle {
		rewrite /directory /dir
		reverse_proxy https://127.0.0.1:14000 {
			header_up Host {host}
			transport http {
				tls_insecure_skip_verify
			}
		}
	}
}
`;
const week = 7 * 24 * 3600;
const pebble = {
  pebble: {
    listenAddress: "127.0.0.1:14000",
    managementListenAddress: "127.0.0.1:15000",
    certificate: `${home}/tls.crt`,
    privateKey: `${home}/tls.key`,
    httpPort: 80,
    tlsPort: 443,
    ocspResponderURL: "",
    externalAccountBindingRequired: false,
    profiles: {
      classic: { description: "What everybody gets", validityPeriod: 13 * week },
      shortlived: {
        description: "The only one for an IP address",
        validityPeriod: week - 24 * 3600,
      },
    },
  },
};

/** Put the machine on it. `knows` says whether the machine has its public address itself. */
export async function connect(machine: Machine, { knows }: { knows: boolean }) {
  const folder = path.resolve("target/release-files/downloads");
  const work = mkdtempSync(path.join(path.resolve("target"), "internet-"));
  const root = async (script: string) => {
    const { status, output } = await machine.root(script);
    if (status !== 0) throw new Error(`${machine.name}: ${script}\n${output}`);
  };
  try {
    await root(`mkdir -p ${home}`);
    const files = { start, get, Caddyfile: caddyfile, "pebble.json": JSON.stringify(pebble), unit };
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(work, name), text);
      machine.put(path.join(work, name), `${home}/${name}`);
    }
    machine.put(await download(folder, pebbles[machine.system]!), `${home}/pebble.tar.gz`);
    machine.put(await download(folder, systems[machine.system].caddy), `${home}/caddy.tar.gz`);
    await root(`set -e; cd ${home}
      mkdir unpacked; tar -xzf pebble.tar.gz -C unpacked; tar -xzf caddy.tar.gz
      mv "$(find unpacked -type f -name pebble)" pebble; chmod 755 pebble caddy get
      ${knows ? "touch knows-its-address" : ""}
      openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 \\
        -subj "/CN=For tests" -keyout tls.key -out tls.crt -addext basicConstraints=critical,CA:TRUE \\
        -addext "subjectAltName=DNS:acme-v02.api.letsencrypt.org,DNS:checkip.amazonaws.com" 2>/dev/null
      cp tls.crt /usr/local/share/ca-certificates/internet.crt
      mv unit /etc/systemd/system/internet.service
      systemctl enable --quiet --now internet`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
