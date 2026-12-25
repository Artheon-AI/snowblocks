// What others made and we pass on, fixed by checksum. After a change of Caddy, run
// scripts/release/licenses-of-caddy.ts, because it brings other modules.

export const POSTGRES = "17.12";
export const CADDY = "2.11.9";

type Download = { url: string; sha256: string };
type System = {
  /** For Docker. A Mac needs none and has none. */
  platform?: string;
  /** What our programs are compiled for. The command line needs nothing of the system. */
  server: string;
  cli: string;
  postgres: Download;
  caddy: Download;
};

const postgres = (target: string, sha256: string) => ({
  url: `https://github.com/theseus-rs/postgresql-binaries/releases/download/${POSTGRES}.0/postgresql-${POSTGRES}.0-${target}.tar.gz`,
  sha256,
});
const caddy = (target: string, sha256: string) => ({
  url: `https://github.com/caddyserver/caddy/releases/download/v${CADDY}/caddy_${CADDY}_${target}.tar.gz`,
  sha256,
});

/** The systems with a package. The names are part of the names of the files. */
export const systems = {
  "linux-x86_64": {
    platform: "linux/amd64",
    server: "x86_64-unknown-linux-gnu",
    cli: "x86_64-unknown-linux-musl",
    postgres: postgres(
      "x86_64-unknown-linux-gnu",
      "af316b6e42266ec0a153bdc9194e0b1b5f12c9ce4f0b13d9a96dfca77d9aaecc",
    ),
    caddy: caddy("linux_amd64", "5b8cb7faf8726a2028ad96a66e54e6e81e8f361bc6175e5d22bbd997cc5177fb"),
  },
  "linux-arm64": {
    platform: "linux/arm64",
    server: "aarch64-unknown-linux-gnu",
    cli: "aarch64-unknown-linux-musl",
    postgres: postgres(
      "aarch64-unknown-linux-gnu",
      "9b3ca376cbdecb297711f9b09bfe834ae0f7c231042de58b7cb4bb2c0a526301",
    ),
    caddy: caddy("linux_arm64", "5e377cff994fc9362a6fcf695c53f226cfca3a3ef85bd3a3687cf252d6310165"),
  },
  "macos-arm64": {
    server: "aarch64-apple-darwin",
    cli: "aarch64-apple-darwin",
    postgres: postgres(
      "aarch64-apple-darwin",
      "2f752033b208f9a6a12ef64a9ee23bf19149cff160841980db1e221bf7d24809",
    ),
    caddy: caddy("mac_arm64", "d075afc620376679a77b453399bf7ada264cab3280b2833e4ed1372abc0c1c13"),
  },
} satisfies Record<string, System>;

export type SystemName = keyof typeof systems;
export const systemNames = Object.keys(systems) as SystemName[];

/** The system of this computer, which it can build and run without imitating another one. */
export function ownSystem(): SystemName {
  const name = `${process.platform === "darwin" ? "macos" : process.platform}-${process.arch === "x64" ? "x86_64" : process.arch}`;
  const known = systemNames.find((system) => system === name);
  if (!known) throw new Error(`There is no package for ${name}.`);
  return known;
}

/** Stands in for Let's Encrypt in the tests. Nobody passes it on. */
const pebble = (processor: string, sha256: string) => ({
  url: `https://github.com/letsencrypt/pebble/releases/download/v2.10.3/pebble-linux-${processor}.tar.gz`,
  sha256,
});
export const pebbles: Partial<Record<SystemName, Download>> = {
  "linux-x86_64": pebble(
    "amd64",
    "7e33cf3e426b67e9e647c44e8cc91683caa8ab331f7a99e5e27fcee291c4c7e2",
  ),
  "linux-arm64": pebble(
    "arm64",
    "1dc8fa9b1dd68529eb62fe685d3a40d5929cea8a17fefbff0940aed0901a1a47",
  ),
};
