/** So many characters a name of an option can have, and so many options one field. */
export const LONGEST_NAME = 60;
export const MOST_OPTIONS = 250;

/** A name as it is saved: without what stands around it. */
export const cleanName = (name: string) =>
  name
    .split(/\p{White_Space}+/u)
    .join(" ")
    .trim();
/** What two options of one list cannot have both, as the server compares it. */
export const optionName = (name: string) =>
  cleanName(name).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** The one among them that has this name, however it is written. */
export const called = <One extends { name: string }>(all: One[], name: string) => {
  const wanted = optionName(name);
  return all.find((one) => optionName(one.name) === wanted);
};
