/**
 * Why the instance refused a change, or nothing when that is not known.
 *
 * A server error says nothing about the change, and neither does an answer without a
 * reason: a proxy can give either for a request that the instance went on to finish.
 * Whoever gets nothing here says that the outcome is unknown, as when nobody answers.
 */
export function knownRefusal<Reason extends string>(answer: {
  error?: { error?: Reason };
  response: Response;
}): Reason | undefined {
  // oxlint-disable-next-line snowblocks/read-refusals-in-one-place -- This is the one place.
  return answer.response.status < 500 ? answer.error?.error : undefined;
}
