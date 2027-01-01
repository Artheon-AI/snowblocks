/** Lint rules of this repository. Each message names what to use instead. */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import { linesOfCode, tooLong } from "./file-length.ts";

type Node = { type: string; value?: unknown; property?: Node; name?: string };
type Comparison = Node & { operator: string; left: Node; right: Node };
type Quasi = { value: { cooked?: string | null } };
type Case = Node & { test?: Node | null };
type Importing = Node & { source?: (Node & { quasis?: Quasi[] }) | null };
type Context = { filename: string; report: (problem: { node: Node; message: string }) => void };

const isStatus = ({ type, property, name }: Node) =>
  type === "MemberExpression" ? property?.name === "status" : name === "status";

/** From the top down. Whatever is in none of these folders starts the app, and sees all of them. */
const layers = ["routes", "app", "features", "sync", "components", "lib"];
const root = path.join(import.meta.dirname, "..");
const src = path.join(root, "apps/web/src");
/** Each folder in here is a block, so nobody has to name a new one. */
const native = "native-blocks";
/** The blocks in this place. A check that finds none would let everything through. */
export function nativeBlocks(place: string) {
  const all = globSync("*/", { cwd: place });
  if (!all.length)
    throw new Error(`No native block was found in ${place}, so nothing keeps them apart.`);
  return all;
}
nativeBlocks(path.join(src, "features", native));
/** The kinds of records, by the list of their pages. A check that finds none would let everything through. */
export function recordKinds(text: string) {
  const [, all = ""] = /\brecordPages = \{([^}]*)\}/.exec(text) ?? [];
  const kinds = [...all.matchAll(/(\w+)"?:/g)].map(([, kind]) => kind!);
  if (!kinds.length)
    throw new Error(
      "No kind of record was found in recordPages, so nothing keeps them in one table.",
    );
  return kinds;
}
const kinds = recordKinds(readFileSync(path.join(src, "lib/place.ts"), "utf8"));
const isNative = (feature: string | undefined) => !!feature?.startsWith(`${native}/`);
/** The features that are a block, or hold those of others. */
const isBlock = (feature: string | undefined) => feature === "blocks" || isNative(feature);
/** The folder a file of the web app is in, and the feature if it has one. A native block is one. */
function placeOf(file: string) {
  const [folder = "", ...names] = path.relative(src, file).split(path.sep);
  const layer = names.length ? layers.indexOf(folder) : -1;
  if (folder !== "features") return { layer, folder, feature: undefined };
  // An import may name the folder and mean the index in it.
  const [first = "", second = ""] = names.map((name) => name.replace(/\.tsx?$/, ""));
  return { layer, folder, feature: first === native ? `${native}/${second}` : first };
}
/** Why this import may not be there. */
function wrongWay(filename: string, wanted: string) {
  if (/^\.\.(\/|$)/.test(wanted))
    return "Write @/ and the folder, or ./ for a file beside this one.";
  const own = wanted.startsWith("@/") ? path.join(src, wanted.slice(2)) : undefined;
  const target = own ?? (wanted.startsWith("./") && path.join(path.dirname(filename), wanted));
  if (!target) return undefined;
  const from = placeOf(filename);
  const to = placeOf(target);
  // Pictures import nothing.
  if (to.folder === "assets") return undefined;
  if (to.layer < from.layer)
    return `${from.folder} may not import from ${layers[to.layer] ?? "the start of the app"}. Imports go ${layers.join(", ")}, in that order. Move what both need further down, or pass it in.`;
  if (from.folder === "features" && to.feature === "shell" && from.feature !== "shell")
    return "The shell puts the features together, so no feature may import from it. Pass in what it needs.";
  if (from.feature !== to.feature && isBlock(from.feature) && isBlock(to.feature))
    return "Blocks do not know each other. The shell joins them, so pass in what this one needs.";
  if (from.feature === "records" && isBlock(to.feature))
    return "The records know no block. Pass in what they need from it.";
  if (isNative(to.feature) && from.feature !== to.feature && from.feature !== "shell")
    return "Only the shell imports a native block, because it puts them together. Pass in what this needs from it.";
  return undefined;
}

export default {
  meta: { name: "snowblocks" },
  rules: {
    "portable-selection": {
      create(context: Context) {
        const report = (node: Node) =>
          context.report({
            node,
            message:
              "Use ControlOrMeta for selection. On a Mac, Control-click opens a menu and Command+A selects all.",
          });
        return {
          'Property[key.name="modifiers"] > ArrayExpression > Literal[value="Control"]': report,
          "CallExpression > Literal"(node: Node) {
            const keys = node.value;
            if (
              typeof keys === "string" &&
              (keys === "Control+a" || keys.includes("{Control>}a{/Control}"))
            )
              report(node);
          },
        };
      },
    },
    "read-refusals-in-one-place": {
      create: (context: Context) => ({
        BinaryExpression(node: Comparison) {
          const { left, right } = node;
          if ((isStatus(left) && right.value === 500) || (isStatus(right) && left.value === 500))
            context.report({
              node,
              message:
                "Use knownRefusal() from @/lib/refusal. It says why the instance refused a change, or that nobody knows.",
            });
        },
      }),
    },
    "ask-no-kind-by-name": {
      create(context: Context) {
        const check = (node: Node, names: (Node | null | undefined)[]) => {
          const kind = kinds.find((one) => names.some((name) => name?.value === one));
          if (kind)
            context.report({
              node,
              message: `This takes every kind but "${kind}" for the same one, also a kind that comes later. Say it for each kind in recordKinds of the CRM, or in a Record<RecordKind, …> beside this, so that the types name a kind that is missing.`,
            });
        };
        return {
          BinaryExpression: (node: Comparison) =>
            /^[!=]==?$/.test(node.operator) && check(node, [node.left, node.right]),
          SwitchCase: (node: Case) => check(node, [node.test]),
        };
      },
    },
    "file-length": {
      create: (context: Context & { sourceCode: { text: string } }) => ({
        Program(node: Node) {
          const file = path.relative(root, context.filename).replaceAll(path.sep, "/");
          const message = tooLong({ file, all: linesOfCode(context.sourceCode.text) });
          if (message) context.report({ node, message });
        },
      }),
    },
    "imports-go-down": {
      create: (context: Context) => {
        const check = (node: Importing) => {
          const { source } = node;
          if (!source) return;
          // A template with a value in it has several parts.
          const [text, ...more] = source.quasis ?? [];
          const wanted = source.value ?? (more.length ? undefined : text?.value.cooked);
          const message =
            typeof wanted === "string"
              ? wrongWay(context.filename, wanted)
              : "Write out what this imports, so that this check can see it.";
          if (message) context.report({ node: source, message });
        };
        return {
          ImportDeclaration: check,
          ExportNamedDeclaration: check,
          ExportAllDeclaration: check,
          ImportExpression: check,
          TSImportType: check,
        };
      },
    },
  },
};
