import type { useAddresses } from "@/features/address/queries";

export type Kind = "claude" | "codex" | "other";
export const kinds: readonly (readonly [Kind, string])[] = [
  ["claude", "Claude Code"],
  ["codex", "Codex"],
  ["other", "Other"],
];
type Place = Pick<ReturnType<typeof useAddresses>, "url" | "reach" | "ip" | "domain">;

/** What someone runs or enters to connect their agent, and what happens after that. */
export function howTo(kind: Kind, { url, reach, ip, domain }: Place) {
  const server = url + "/mcp";
  if (kind === "other")
    return { title: "Address", code: server, then: elsewhere(reach, !!ip && !domain) };
  return {
    title: "Run in your terminal",
    code:
      kind === "codex"
        ? `codex mcp add snowblocks --url ${server}`
        : // Without the scope it is only there in the folder where someone ran it.
          `claude mcp add --scope user --transport http snowblocks ${server}\nclaude mcp login snowblocks`,
    then: "Your browser opens and asks if you allow it.",
  };
}

/** Says nothing about chats in the cloud until the instance has said who can reach it. */
function elsewhere(reach: Place["reach"], bare: boolean) {
  const add = "Add it as an MCP server in your agent";
  const cloud = "Agents that run in the cloud, such as chats on claude.ai,";
  if (reach === "machine") return `${add}. ${cloud} can’t reach this machine.`;
  if (reach === "network") return `${add}. ${cloud} can’t reach your network.`;
  if (reach === "internet" && bare) return `${add}. ${cloud} need your own domain.`;
  return reach ? `${add}, or as a connector in Claude or ChatGPT.` : `${add}.`;
}
