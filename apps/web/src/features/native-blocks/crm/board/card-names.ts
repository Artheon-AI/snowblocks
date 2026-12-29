/**
 * What the card of a deal is called: the company as its title, and below it what is left of the
 * name of the deal. Where that name does not begin with the company, such as after the company got
 * another name, all of it stands below. Without a company that somebody may see it is the title.
 */
export function namesOf(
  deal: string,
  company: string | undefined,
): { title: string; rest: string } {
  if (!company) return { title: deal, rest: "" };
  const behind = deal.slice(company.length);
  // "Halden" is not the beginning of "Haldenberg" or of "Halden's", and neither of "Halden-Nord".
  const isSaid = deal.startsWith(company) && /^(?:$|[\s,:;–—])/.test(behind);
  const rest = isSaid ? behind.replace(/^[\s,:;–—]*(?:-\s+)?/, "") : deal;
  const [first = ""] = rest;
  return { title: company, rest: first.toUpperCase() + rest.slice(first.length) };
}
