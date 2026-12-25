import { readFileSync } from "node:fs";

import { CADDY, POSTGRES } from "./pins.ts";

// Says when PostgreSQL 17 or Caddy has a newer version than our packages, because their fixes reach
// people only through a release of ours. .github/workflows/notice.yml runs it each day and fails
// until pins.ts has the new version, so GitHub sends a mail.

type Versions = { postgres: string; caddy: string };

const isHigher = (one: string, other: string) =>
  one.localeCompare(other, "en", { numeric: true }) > 0;

export function whatIsNewer(ours: Versions, out: Versions) {
  const found: string[] = [];
  const say = (name: string, version: string, known: string, notes: string) =>
    isHigher(version, known) &&
    found.push(`${name} ${version} is out, and we have ${known}. What changed: ${notes}`);
  say(
    "PostgreSQL",
    out.postgres,
    ours.postgres,
    `https://www.postgresql.org/docs/release/${out.postgres}/`,
  );
  say(
    "Caddy",
    out.caddy,
    ours.caddy,
    `https://github.com/caddyserver/caddy/releases/tag/v${out.caddy}`,
  );
  return found;
}

async function ask(url: string, init?: RequestInit) {
  const answer = await fetch(url, init);
  if (!answer.ok) throw new Error(`${url} answered ${String(answer.status)}.`);
  return answer;
}

if (import.meta.main) {
  const major = POSTGRES.split(".")[0]!;
  const all = (await (await ask("https://www.postgresql.org/versions.json")).json()) as {
    major: string;
    latestMinor: string;
  }[];
  const minor = all.find((one) => one.major === major)?.latestMinor;
  if (!minor) throw new Error(`postgresql.org does not list PostgreSQL ${major}.`);
  // Without the API, which answers a shared computer of GitHub only now and then.
  const latest = await ask("https://github.com/caddyserver/caddy/releases/latest");
  const caddy = /\/tag\/v([\d.]+)$/.exec(latest.url)?.[1];
  if (!caddy) throw new Error(`The newest Caddy is not at ${latest.url}.`);
  const out = { postgres: `${major}.${minor}`, caddy };
  const found = whatIsNewer({ postgres: POSTGRES, caddy: CADDY }, out);

  if (found.some((one) => one.startsWith("PostgreSQL"))) {
    const built = `https://github.com/theseus-rs/postgresql-binaries/releases/tag/${out.postgres}.0`;
    const { ok } = await fetch(built);
    found.push(ok ? `Its files are at ${built}` : "theseus-rs has not built it yet.");
  }
  const [, base] = /nonroot@(sha256:\w+)/.exec(
    readFileSync("scripts/release/image.Dockerfile", "utf8"),
  )!;
  const manifest = await ask("https://gcr.io/v2/distroless/cc-debian12/manifests/nonroot", {
    headers: { accept: "application/vnd.oci.image.index.v1+json" },
  });
  const digest = manifest.headers.get("docker-content-digest");
  // It is built anew every few days, mostly without a reason for us. So this alone is no notice.
  const note = `The base of the image has the digest ${digest!}${digest === base ? ", as in" : ". Another one is in"} image.Dockerfile.`;

  if (found.length) {
    console.error(
      `${found.join("\n")}\n${note}\nUpdate scripts/release/pins.ts and release it, see docs/release.md.`,
    );
    process.exit(1);
  }
  console.log(`PostgreSQL ${out.postgres} and Caddy ${out.caddy} are the newest. ${note}`);
}
