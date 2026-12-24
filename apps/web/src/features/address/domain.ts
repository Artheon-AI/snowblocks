import type { components, SnowblocksApiClient } from "@snowblocks/api-client";

import { ask, privateRequest } from "@/lib/api";

/** The domain in whatever someone typed or pasted, or nothing if there is none. */
export function domainIn(typed: string) {
  try {
    return new URL("https://" + typed.trim().replace(/^https?:\/\//i, "")).hostname;
  } catch {
    return undefined;
  }
}

/** Under these, companies register names one level deeper, as in example.co.uk. */
const second = ["ac", "co", "com", "edu", "gov", "net", "org"];
/** What a domain provider calls the record: the part before the registered name. */
export function recordName(domain: string) {
  const labels = domain.split(".");
  const [suffix = "", before = ""] = labels.toReversed();
  const registered = suffix.length === 2 && second.includes(before) ? 3 : 2;
  return labels.slice(0, -registered).join(".") || "@";
}

type Place = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  signedOut: () => void;
};
/** The instance answers at this domain for a while, if a proxy leads there. */
export const checkDomain = ({ client, actor, signedOut }: Place, domain: string) =>
  ask(
    () =>
      client.POST("/api/address/check", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor, domain },
      }),
    signedOut,
  );
export const removeDomain = ({ client, actor, signedOut }: Place) =>
  ask(
    () =>
      client.POST("/api/address/domain/remove", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: actor,
      }),
    signedOut,
  );

/** What answers at the domain, if it is this browser that can reach it there. */
async function proofAt(domain: string, signal: AbortSignal) {
  try {
    const answer = await fetch(`https://${domain}/api/address/proof`, {
      ...{
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      },
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    const { proof } = (await answer.json()) as { proof?: unknown };
    return typeof proof === "string" ? proof : undefined;
  } catch {
    // The record, the certificate or the proxy is not there yet.
    return undefined;
  }
}

/**
 * Try until the domain leads to this instance, then use it. Says nothing once it does, or if
 * nobody waits any more, and otherwise why it never will.
 */
export async function connectDomain(place: Place, domain: string, signal: AbortSignal) {
  while (!signal.aborted) {
    let refused = await checkDomain(place, domain);
    const proof = refused ? undefined : await proofAt(domain, signal);
    if (proof && !signal.aborted) {
      refused = await ask(
        () =>
          place.client.POST("/api/address/domain", {
            ...privateRequest,
            signal: AbortSignal.timeout(15000),
            body: { actor: place.actor, domain, proof },
          }),
        place.signedOut,
      );
      if (!refused) return undefined;
    }
    // The record can still lead somewhere else, and the instance may answer the next time.
    if (refused && refused !== "unknown" && refused !== "domain_unproven") return refused;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return undefined;
}
