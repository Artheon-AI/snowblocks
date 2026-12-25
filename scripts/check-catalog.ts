import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// The ready-made apps, as catalog/README.md describes them. Blocks of people remember their app by
// its ID and show its logo, so neither may ever be missing.

type App = {
  id: string;
  name: string;
  job: string;
  about: string;
  address?: string;
  ask?: { label: string; placeholder: string; after: string; hint: string };
  logo: string;
  fit: number;
  offered: boolean;
};
type Catalog = {
  jobs: { id: string; name: string }[];
  apps: App[];
  /** Each ID that a version of Snowblocks ever had, with its logo. */
  shipped: Record<string, string>;
  /** The logos by the names of their files. */
  logos: Record<string, string>;
  readme: string;
};

function isAppAddress(text: string) {
  const url = URL.parse(text);
  return url?.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".");
}
const isPicture = (file: string, text: string) =>
  file.endsWith(".svg") ? text.includes("<svg") : text.startsWith("\x89PNG");
/** A drawing that loads something else would ask another host for it. */
const loads =
  /<script|<foreignObject|\b(?:href|src)\s*=\s*["'](?!#|data:)|url\(\s*["']?(?!#|data:)/i;

function problems({ jobs, apps, shipped, logos, readme }: Catalog): string[] {
  const found: string[] = [];
  for (const [id, logo] of Object.entries(shipped))
    if (!apps.some((app) => app.id === id && app.logo === logo))
      found.push(`${id} with the logo ${logo} was shipped and is not in the list any more.`);
  const twice = apps.filter(({ id }, at) => apps.findIndex((app) => app.id === id) !== at);
  found.push(...twice.map(({ id }) => `${id} is there twice.`));
  for (const { id, name, job, about, address, ask, logo, fit } of apps) {
    const wrong = (what: string) => found.push(`${id} ${what}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) wrong("is no ID of lowercase letters and digits.");
    if (!(id in shipped)) wrong("is not in shipped.json.");
    if (!name || !about) wrong("has no name or says nothing about itself.");
    if (!jobs.some((known) => known.id === job)) wrong(`has the unknown job ${job}.`);
    if (!address === !ask) wrong("needs either an address or the part of it to ask for.");
    if (address && !isAppAddress(address)) wrong(`has the wrong address ${address}.`);
    if (ask) {
      if (!ask.label || !ask.hint) wrong("does not say what to ask for.");
      if (
        !/^\.[a-z0-9-]+\./.test(ask.after) ||
        !isAppAddress(`https://${ask.placeholder}${ask.after}`)
      )
        wrong("makes no address of the part it asks for.");
    }
    if (!isPicture(logo, logos[logo] ?? "")) wrong(`has no logo ${logo}.`);
    if (!(fit > 0.4 && fit < 1.1)) wrong("does not say how large its logo is.");
  }
  for (const [file, text] of Object.entries(logos)) {
    if (!apps.some(({ logo }) => logo === file)) found.push(`Nothing uses the logo ${file}.`);
    if (!readme.includes(`| \`${file}\` |`))
      found.push(`README.md does not say where ${file} is from.`);
    if (file.endsWith(".svg") && loads.test(text)) found.push(`${file} loads something.`);
  }
  return found;
}

const read = (file: string) => readFileSync(`catalog/${file}`, "utf8");
const catalog: Catalog = {
  ...(JSON.parse(read("apps.json")) as Pick<Catalog, "jobs" | "apps">),
  shipped: JSON.parse(read("shipped.json")) as Record<string, string>,
  logos: Object.fromEntries(
    readdirSync("catalog/logos").map((file) => [
      file,
      readFileSync(`catalog/logos/${file}`, "latin1"),
    ]),
  ),
  readme: read("README.md"),
};
const now = problems(catalog);
if (now.length) {
  console.error(`${now.join("\n")}\nSee catalog/README.md.`);
  process.exit(1);
}

// Each of these mistakes shows.
const [first, second] = catalog.apps as [App, App];
const { [first.logo]: _, ...fewer } = catalog.logos;
const instead = (app: Partial<App>) => ({ apps: [{ ...first, ...app }, ...catalog.apps.slice(1)] });
const mistakes: [Partial<Catalog>, RegExp][] = [
  [{ apps: catalog.apps.slice(1) }, /was shipped and is not in the list/],
  [{ logos: fewer }, /has no logo/],
  [instead({ logo: second.logo }), /was shipped and is not in the list/],
  [instead({ id: second.id }), /is there twice/],
  [instead({ address: "http://example.com" }), /has the wrong address/],
  [instead({ ask: catalog.apps.find(({ ask }) => ask)!.ask! }), /needs either/],
  [{ shipped: {} }, /is not in shipped/],
  [{ logos: { ...catalog.logos, "x.svg": '<svg><image href="https://a.example"/>' } }, /loads/],
];
for (const [mistake, expected] of mistakes)
  assert.match(problems({ ...catalog, ...mistake }).join("\n"), expected);
console.log(`The ${String(catalog.apps.length)} ready-made apps are complete.`);
