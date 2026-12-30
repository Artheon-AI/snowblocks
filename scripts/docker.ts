import { execFileSync } from "node:child_process";

/** Whether Docker itself runs without root. */
export function isRootless() {
  const options = ["info", "--format", "{{.SecurityOptions}}"];
  return execFileSync("docker", options, { encoding: "utf8" }).includes("name=rootless");
}

/**
 * Who a container has to be, so that what it writes into a folder of ours belongs to us. Where Docker
 * itself runs without root, its root is already us, and our own number is somebody else.
 */
export function asOurselves() {
  if (isRootless()) return [];
  return ["--user", `${String(process.getuid!())}:${String(process.getgid!())}`];
}
