import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// The licenses of the Rust crates and web packages that our own programs are made of.

const isLicense = /^(licen[sc]es?|unlicense|copying|copyright|notice)([._-].*)?$/i;
const line = `${"=".repeat(80)}\n\n`;

/** What crates bring along that others wrote, with the place of its license. */
const inside: Record<string, string> = {
  "openssl-src": "openssl/LICENSE.txt",
  "libdbus-sys": "vendor/dbus/COPYING",
};

type Metadata = {
  packages: {
    id: string;
    name: string;
    version: string;
    license: string | null;
    source: string | null;
    manifest_path: string;
  }[];
  resolve: {
    nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[];
  };
};

/** The text that a crate has only where it is developed. */
function elsewhere(name: string) {
  const known: Record<string, string> = { "alloc-stdlib": "alloc-stdlib", selectors: "mpl-2.0" };
  const text = /^(objc2|block2|dispatch2)(-|$)/.test(name) ? "objc2" : known[name];
  return text && path.join(import.meta.dirname, `licenses/${text}.txt`);
}

/** The crates that are compiled into a program of ours for a system. */
function cratesIn(manifest: string, features: string[], target: string) {
  const { packages, resolve } = JSON.parse(
    execFileSync(
      "cargo",
      [
        ...["metadata", "--locked", "--format-version=1", `--filter-platform=${target}`],
        ...["--manifest-path", manifest, "--features", features.join()],
      ],
      { encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "ignore"] },
    ),
  ) as Metadata;
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const own = packages.find(({ manifest_path: file }) => file === path.resolve(manifest))!;
  const used = new Set([own.id]);
  // A set also visits what is added on the way. What only tests and builds need stays out, except
  // for the crate that brings the source of a library.
  for (const id of used)
    for (const { pkg, dep_kinds: kinds } of nodes.get(id)?.deps ?? [])
      if (kinds.some(({ kind }) => kind === null) || pkg.includes("openssl-src")) used.add(pkg);
  return packages.filter(({ id }) => used.has(id));
}
export type Compiled = { manifest: string; features: string[]; target: string };

/** The licenses of everything that is compiled into these programs of ours. */
export function rustLicenses(programs: Compiled[]) {
  const crates = programs.flatMap(({ manifest, features, target }) =>
    cratesIn(manifest, features, target),
  );

  const texts = new Map<string, string[]>();
  const add = (user: string, text: string) => {
    const clean = text.replaceAll("\r\n", "\n").trim();
    texts.set(clean, [...(texts.get(clean) ?? []), user]);
  };
  for (const { name, version, license, source, manifest_path: manifest } of crates) {
    // Ours have the license of the whole package.
    if (!source) continue;
    const folder = path.dirname(manifest);
    const found = readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((file) => isLicense.test(file.split(path.sep)[0]!))
      .map((file) => path.join(folder, file))
      .filter((file) => statSync(file).isFile());
    if (name in inside) found.push(path.join(folder, inside[name]!));
    const other = elsewhere(name);
    if (!found.length && other) found.push(other);
    if (!found.length) throw new Error(`The crate ${name} has no license text.`);
    for (const file of found)
      add(`${name} ${version} (${license ?? "see below"})`, readFileSync(file, "utf8"));
  }
  const root = execFileSync("rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
  const standard = path.join(root, "share/doc/rust/licenses");
  for (const name of ["MIT.txt", "Apache-2.0.txt"])
    add(
      "The standard library of Rust (MIT OR Apache-2.0)",
      readFileSync(path.join(standard, name), "utf8"),
    );
  if (programs.some(({ target }) => target.endsWith("-musl")))
    add("musl (MIT)", readFileSync(path.join(import.meta.dirname, "licenses/musl.txt"), "utf8"));
  return [...texts]
    .map(([text, users]) => ({ text, users: [...new Set(users)].toSorted() }))
    .toSorted((a, b) => (a.users[0]! < b.users[0]! ? -1 : 1))
    .map(({ text, users }) => `${line}${users.map((user) => `- ${user}\n`).join("")}\n${text}\n`)
    .join("\n");
}

/** Vite lists the code in the page. These come in through its styles: fonts, and Tailwind. */
export function styleLicenses() {
  const { dependencies } = JSON.parse(readFileSync("apps/web/package.json", "utf8")) as {
    dependencies: Record<string, string>;
  };
  const fonts = Object.keys(dependencies).filter((name) => name.startsWith("@fontsource"));
  return ["tailwindcss", ...fonts]
    .map((name) => {
      const folder = path.join("apps/web/node_modules", name);
      const file = path.join(folder, "LICENSE");
      if (!existsSync(file)) throw new Error(`${name} has no license text.`);
      const about = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as {
        version: string;
        license: string;
      };
      return `\n---\n\n## ${name} - ${about.version} (${about.license})\n\n${readFileSync(file, "utf8")}`;
    })
    .join("");
}
