import { execFileSync } from "node:child_process";

/**
 * Who a container has to be, so that what it writes into a folder of ours belongs to us. Where Docker
 * itself runs without root, its root is already us, and our own number is somebody else.
 */
export function asOurselves() {
  const options = ["info", "--format", "{{.SecurityOptions}}"];
  if (execFileSync("docker", options, { encoding: "utf8" }).includes("name=rootless")) return [];
  return ["--user", `${String(process.getuid!())}:${String(process.getgid!())}`];
}
