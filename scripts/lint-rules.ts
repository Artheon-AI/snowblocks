/** Lint rules of this repository. Each message names what to use instead. */
type Node = { type: string; value?: unknown; property?: Node; name?: string };
type Comparison = Node & { left: Node; right: Node };
type Context = { report: (problem: { node: Node; message: string }) => void };

const isStatus = ({ type, property, name }: Node) =>
  type === "MemberExpression" ? property?.name === "status" : name === "status";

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
  },
};
