// PROTOTYPE ONLY. Records that are there twice. The same email address, website or profile makes two
// of them the same. The same name or phone number only suggests it, and somebody decides.
import { inOrder } from "./many";
import { recordIn, recordsOf, type Data, type Kind, type Rec, type Ref, type Value } from "./model";
import { plainName } from "./naming";

export type Twin = { rec: Rec; sure: boolean; why: string };
export type Pair = { a: Rec; b: Rec; sure: boolean; why: string };

const text = (value: Value) => (typeof value === "string" ? value.trim().toLowerCase() : "");
const phone = (value: Value) => text(value).replace(/\D/g, "").replace(/^0+/, "").slice(-9);
const profile = (value: Value) =>
  text(value)
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/$/, "");

type Sign = { key: string; sure: boolean; why: string };
/** Everything by which a record can be known again. */
function signsOf(kind: Kind, name: string, values: Record<string, Value>): Sign[] {
  const signs: Sign[] = [];
  const add = (key: string, said: string, sure: boolean, why: string) => {
    if (said) signs.push({ key: `${key}:${said}`, sure, why });
  };
  if (kind === "person")
    for (const email of inOrder(values, "emails"))
      add("email", text(email), true, "Same email address");
  if (kind === "company") add("domain", text(values.domain), true, "Same website");
  if (kind !== "deal") {
    add("profile", profile(values.linkedin), true, "Same profile");
    for (const number of inOrder(values, "phones").map(phone))
      if (number.length >= 7) add("phone", number, false, "Same phone number");
  }
  // Two deals with one name are the same only at the same company.
  const where = kind === "deal" ? `@${text(values.company)}` : "";
  const plain = plainName(name);
  if (plain) add("name", `${plain}${where}`, false, "Same name");
  return signs;
}

type Index = Map<string, Rec[]>;
const known = new WeakMap<Data["records"], Partial<Record<Kind, Index>>>();
function indexOf(data: Data, kind: Kind): Index {
  const all = known.get(data.records) ?? {};
  known.set(data.records, all);
  let index = all[kind];
  if (!index) {
    index = new Map();
    for (const rec of recordsOf(data, kind))
      for (const { key } of signsOf(kind, rec.name, rec.values))
        index.set(key, [...(index.get(key) ?? []), rec]);
    all[kind] = index;
  }
  return index;
}

/** Two contacts of one name at two companies are two people. */
const elsewhere = (kind: Kind, a: Rec["values"], b: Rec["values"]) => {
  const [here, there] = [inOrder(a, "companies"), inOrder(b, "companies")];
  return (
    kind === "person" &&
    here.length > 0 &&
    there.length > 0 &&
    !here.some((one) => there.includes(one))
  );
};

/** The record that is there already, if one fits. What is sure comes first. */
export function twinOf(
  data: Data,
  kind: Kind,
  name: string,
  values: Record<string, Value>,
  not?: Ref,
): Twin | undefined {
  const index = indexOf(data, kind);
  for (const { key, sure, why } of signsOf(kind, name, values)) {
    const rec = index
      .get(key)
      ?.find((one) => one.ref !== not && (sure || !elsewhere(kind, one.values, values)));
    if (rec) return { rec, sure, why };
  }
  return undefined;
}

export const pairKey = (a: Ref, b: Ref): string => [a, b].sort().join(" ");

const pairs = new WeakMap<Data["records"], Pair[]>();
/** Every two that look alike, without those somebody said are not the same. */
export function pairsIn(data: Data): Pair[] {
  let found = pairs.get(data.records);
  if (!found) {
    const seen = new Map<string, Pair>();
    for (const kind of ["company", "person"] as const)
      for (const [key, recs] of indexOf(data, kind)) {
        // A switchboard number is shared by a whole company.
        if (recs.length < 2 || recs.length > 4) continue;
        for (const [at, a] of recs.entries())
          for (const b of recs.slice(at + 1)) {
            const sign = signsOf(kind, a.name, a.values).find((one) => one.key === key);
            if (!sign || a.ref === b.ref) continue;
            if (!sign.sure && elsewhere(kind, a.values, b.values)) continue;
            const known = seen.get(pairKey(a.ref, b.ref));
            if (known?.sure || (known && !sign.sure)) continue;
            // The older one is kept unless somebody turns it round.
            const [first, second] = a.created <= b.created ? [a, b] : [b, a];
            seen.set(pairKey(a.ref, b.ref), { a: first, b: second, ...sign });
          }
      }
    found = [...seen.values()].sort(
      (a, b) => Number(b.sure) - Number(a.sure) || a.a.name.localeCompare(b.a.name),
    );
    pairs.set(data.records, found);
  }
  const apart = new Set(data.config.all.apart);
  return found.filter(
    ({ a, b }) =>
      !apart.has(pairKey(a.ref, b.ref)) && recordIn(data, a.ref) && recordIn(data, b.ref),
  );
}
