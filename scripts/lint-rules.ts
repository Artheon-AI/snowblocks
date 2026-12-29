/** Lint rules of this repository. Each message names what to use instead. */
import path from "node:path";

type Node = { type: string; value?: unknown; property?: Node; name?: string };
type Comparison = Node & { left: Node; right: Node };
type Importing = Node & { source?: Node | null };
type Context = { filename: string; report: (problem: { node: Node; message: string }) => void };

const isStatus = ({ type, property, name }: Node) =>
  type === "MemberExpression" ? property?.name === "status" : name === "status";

/** From the top down. Whatever is in none of these folders starts the app, and sees all of them. */
const layers = ["routes", "app", "features", "sync", "components", "lib"];
const src = path.join(import.meta.dirname, "../apps/web/src");
/** The features that are a block, or hold those of others. */
const blocks = ["blocks", "native-blocks"];
const isBlock = (feature: string | undefined) => blocks.includes(feature ?? "");
/** The folder a file of the web app is in, and the feature if it has one. */
function placeOf(file: string) {
  const [folder = "", feature, ...rest] = path.relative(src, file).split(path.sep);
  const layer = feature === undefined ? -1 : layers.indexOf(folder);
  return { layer, folder, feature: folder === "features" && rest.length ? feature : undefined };
}
/** Why this import may not be there. */
function wrongWay(filename: string, wanted: string) {
  if (wanted.startsWith("../")) return "Write @/ and the folder, or ./ for a file beside this one.";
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
  return undefined;
}

export default {
  meta: { name: "snowblocks" },
  rules: {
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
    "imports-go-down": {
      create: (context: Context) => {
        const check = (node: Importing) => {
          const { source } = node;
          if (typeof source?.value !== "string") return;
          const message = wrongWay(context.filename, source.value);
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
