//! What a text can say of one person: their whole name, their addresses and their numbers, in any
//! spelling that somebody types. `save/erase.rs` takes them out of the texts about whoever is erased.
//!
//! Only a name part in an earlier text needs its capitals. Accents make no difference.
//! A name counts in both orders and only as whole
//! words, so "Ann Lee" is not in "Ann Leeds", but it is in "Ann-Lee" and in "ann.lee@home.example". A
//! number is the same with and without its country, the `0` before it and whatever stands between its
//! digits. What could as well be something else is left to a person, see `uncertain`: a first or a last
//! name by itself, and a number of less than six digits.
mod details;
mod known;
mod parts;
mod whole;

use self::parts::Part;
pub(super) use self::whole::Identifiers;

use std::ops::Range;

use unicode_normalization::char::{decompose_canonical, is_combining_mark};

pub(super) use self::known::known;

/// A number with fewer digits than this can be anything.
const SURE: usize = 6;
/// So many digits a number has at least without its country, and so many a country has at most.
const WITHOUT_COUNTRY: usize = 7;
const COUNTRY: usize = 3;
/// So many characters can stand between two words of a name, or two digits of a number.
const BETWEEN: usize = 3;

const SITE: &[char] = &[
    'l', 'i', 'n', 'k', 'e', 'd', 'i', 'n', '.', 'c', 'o', 'm', '/',
];

/// The endings that stand before another one, as in `.tar.gz`. Whatever else stands there may be the
/// rest of a longer address, which is somebody else's.
const INNER: [&str; 20] = [
    "tar", "pdf", "csv", "tsv", "txt", "json", "xml", "html", "sql", "log", "eml", "ics", "vcf",
    "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt",
];

/// Byte ranges in the original name. Both the list and the erase read it this way.
pub(super) struct InName {
    pub(super) sure: Vec<Range<usize>>,
    pub(super) uncertain: Vec<Range<usize>>,
}

/// Everything by which a text can name one person.
#[derive(Debug, Default)]
pub(super) struct Traces {
    names: Vec<Name>,
    /// First and last names by themselves.
    parts: Vec<Part>,
    emails: Vec<Vec<char>>,
    /// Such as `in/nora-lind`.
    profiles: Vec<Vec<char>>,
    numbers: Vec<Number>,
}

/// The words of a name, each with whether it can also stand right behind the one before, as in
/// "O'Brien".
type Name = Vec<(Vec<char>, bool)>;

#[derive(Debug, PartialEq)]
struct Number {
    digits: Vec<char>,
    /// Whether it begins with its country.
    whole: bool,
}

/// A letter as it is compared, and where it stands in the text.
struct Letter {
    is: char,
    at: Range<usize>,
}

/// A name can be part of an address, or name several people. Replace it only once.
pub(super) fn combine(places: &mut Vec<Range<usize>>) {
    places.sort_by_key(|r| r.start);
    places.dedup_by(|next, last| {
        if next.start >= last.end {
            return false;
        }
        last.end = last.end.max(next.end);
        true
    });
}

pub(super) fn replace(text: &str, found: &[Range<usize>], instead: &str) -> Option<String> {
    if found.is_empty() {
        return None;
    }
    let (mut says, mut from) = (String::new(), 0);
    for place in found {
        says.push_str(&text[from..place.start]);
        says.push_str(instead);
        from = place.end;
    }
    says.push_str(&text[from..]);
    Some(says)
}

impl Traces {
    /// What they were called at one time. Whoever had only one of both names is called by that.
    pub(super) fn named(&mut self, first: &str, last: &str) {
        let (first, last) = (first.trim(), last.trim());
        for order in [[first, last], [last, first]] {
            add(&mut self.names, words(&order.join(" ")));
        }
        for part in [first, last] {
            Part::add(&mut self.parts, part);
            let small = |word: &&str| !word.starts_with(char::is_uppercase);
            // Such as the "van" of a last name, unless somebody types all of it like that.
            let all_small = part.split_whitespace().all(|word| small(&word));
            for word in part.split_whitespace() {
                if (all_small || !small(&word)) && word.chars().count() > 1 {
                    Part::add(&mut self.parts, word);
                }
            }
        }
    }

    /// Nothing else is known of the names, so one that was all they had can go.
    pub(super) fn settle(&mut self) {
        let single = |name: &Name| {
            let apart = name.iter().skip(1).filter(|(_, joined)| !joined);
            apart.count() == 0
        };
        if self.names.iter().any(|name| !single(name)) {
            self.names.retain(|name| !single(name));
        }
        let names = &self.names;
        self.parts.retain(|part| !names.contains(&part.name));
    }

    pub(super) fn email(&mut self, written: &str) {
        add(&mut self.emails, letters(written.trim()));
    }

    /// By its key, see `field/value.rs`.
    pub(super) fn profile(&mut self, key: &str) {
        add(&mut self.profiles, letters(key));
    }

    pub(super) fn number(&mut self, written: &str) {
        let written = written.trim();
        let digits: Vec<_> = written.chars().filter(char::is_ascii_digit).collect();
        let country = written.starts_with('+') || digits.starts_with(&['0', '0']);
        let digits = digits.strip_prefix(&['0', '0']).unwrap_or(&digits).to_vec();
        add(
            &mut self.numbers,
            Number {
                digits,
                whole: country,
            },
        );
    }

    /// The text with `instead` in every place that names them, or none if there is no such place.
    /// With `alone` also in those that only seem to.
    pub(super) fn without(&self, text: &str, instead: &str, alone: bool) -> Option<String> {
        replace(text, &self.find(text, alone), instead)
    }

    /// The last ending can be anything. Once an inner one is unknown, an address
    /// before it might be part of a longer address. Leave that choice to a person.
    pub(super) fn in_name(name: &str, people: &[&Self]) -> InName {
        let mut sure: Vec<_> = people
            .iter()
            .flat_map(|one| one.find(name, false))
            .collect();
        let mut uncertain: Vec<_> = people.iter().flat_map(|one| one.find(name, true)).collect();
        let mut known = true;
        let mut stem = name;
        while let Some((before, ending)) = stem.rsplit_once('.') {
            known &=
                stem.len() == name.len() || INNER.contains(&ending.to_ascii_lowercase().as_str());
            stem = before;
            if known {
                sure.extend(people.iter().flat_map(|one| one.find(stem, false)));
            } else if stem.contains('@') || stem.contains("%40") {
                let letters = folded(stem);
                for (at, first) in letters.iter().enumerate() {
                    if people
                        .iter()
                        .any(|one| one.email_at(&letters, at) == Some(letters.len()))
                    {
                        uncertain.push(first.at.start..stem.len());
                    }
                }
            } else {
                break;
            }
        }
        combine(&mut sure);
        uncertain.retain(|place| {
            !sure
                .iter()
                .any(|r| r.start < place.end && r.end > place.start)
        });
        combine(&mut uncertain);
        InName { sure, uncertain }
    }

    /// One person's first name may be part of another person's whole name.
    pub(super) fn uncertain(text: &str, people: &[&Self]) -> Vec<Range<usize>> {
        let mut places: Vec<_> = people.iter().flat_map(|one| one.find(text, true)).collect();
        places.sort_by_key(|r| r.start);
        places.dedup();
        for person in people {
            person.omit_sure(text, &mut places);
        }
        places
    }

    fn omit_sure(&self, text: &str, places: &mut Vec<Range<usize>>) {
        if places.is_empty() {
            return;
        }
        let sure = self.find(text, false);
        places.retain(|place| {
            let at = sure.partition_point(|r| r.end <= place.start);
            sure.get(at).is_none_or(|r| r.start >= place.end)
        });
    }

    pub(super) fn find(&self, text: &str, alone: bool) -> Vec<Range<usize>> {
        let text = folded(text);
        let (mut all, mut at) = (Vec::new(), 0);
        while at < text.len() {
            let ends = [
                self.email_at(&text, at),
                self.profile_at(&text, at),
                self.number_at(&text, at, alone),
                names_at(&self.names, &text, at),
                alone.then(|| self.part_at(&text, at, None)).flatten(),
            ];
            if let Some(end) = ends.into_iter().flatten().max() {
                all.push(text[at].at.start..text[end - 1].at.end);
                at = end;
            } else {
                at += 1;
            }
        }
        all
    }

    fn part_at(&self, text: &[Letter], at: usize, original: Option<&str>) -> Option<usize> {
        self.parts
            .iter()
            .filter_map(|part| part.at(text, at, original))
            .max()
    }

    pub(in crate::records) fn earlier(&self, original: &str) -> Vec<Range<usize>> {
        let text = folded(original);
        text.iter()
            .enumerate()
            .filter_map(|(at, letter)| {
                let end = self.part_at(&text, at, Some(original))?;
                Some(letter.at.start..text[end - 1].at.end)
            })
            .collect()
    }

    fn email_at(&self, text: &[Letter], at: usize) -> Option<usize> {
        let before = at.checked_sub(1).map(|at| text[at].is);
        let further = at.checked_sub(2).map(|at| text[at].is);
        // More of it stands before, so it is the address of somebody else.
        if before.is_some_and(char::is_alphanumeric)
            || before.is_some_and(|one| "._%+-".contains(one))
                && further.is_some_and(char::is_alphanumeric)
        {
            return None;
        }
        let ends = self.emails.iter().filter_map(|email| {
            let end = after(text, at, email).or_else(|| {
                let split = email.iter().rposition(|c| *c == '@')?;
                let here = after(text, at, &email[..split])?;
                let domain = after(text, here, &['%', '4', '0'])?;
                after(text, domain, &email[split + 1..])
            })?;
            let goes_on =
                text.get(end).is_some_and(|next| ".-".contains(next.is)) && !is_edge(text, end + 1);
            (is_edge(text, end) && !goes_on).then_some(end)
        });
        ends.max()
    }

    /// With all of its link before it and behind it.
    fn profile_at(&self, text: &[Letter], at: usize) -> Option<usize> {
        if self.profiles.is_empty() || !is_start(text, at) {
            return None;
        }
        let mut site = at;
        for scheme in ["https://", "http://"] {
            site = after(text, site, &letters(scheme)).unwrap_or(site);
        }
        // Such as `www.` or `cz.`.
        let is_host = |one: &Letter| one.is.is_alphanumeric() || ".-".contains(one.is);
        let host = text[site..].iter().take_while(|one| is_host(one)).count();
        let page = (site..=site + host).find_map(|from| after(text, from, SITE))?;
        let ends = self.profiles.iter().filter_map(|profile| {
            let end = after(text, page, profile)?;
            let more = text.get(end).is_some_and(|next| "-_%".contains(next.is));
            (is_edge(text, end) && !more).then_some(end)
        });
        let end = ends.max()?;
        let is_link = |one: &&Letter| !one.is.is_whitespace() && !"<>()[]\"',;".contains(one.is);
        let rest = match text.get(end).map(|next| next.is) {
            Some('/' | '?' | '#') => text[end..].iter().take_while(is_link).count(),
            _ => 0,
        };
        let link = &text[end..end + rest];
        let closing = link.iter().rev().take_while(|one| ".!?:".contains(one.is));
        Some(end + rest - closing.count())
    }

    fn number_at(&self, text: &[Letter], at: usize, alone: bool) -> Option<usize> {
        let plus = text[at].is == '+';
        let mut from = at + usize::from(plus);
        let opens = text.get(from).is_some_and(|one| one.is == '(');
        from += usize::from(opens);
        let is_digit = |at: usize| text.get(at).is_some_and(|one| one.is.is_ascii_digit());
        let before = at.checked_sub(1).map(|at| text[at].is);
        if !is_digit(from)
            || before.is_some_and(|one| one.is_alphanumeric() || one == '+')
            || has_country(&text[..at])
        {
            return None;
        }
        let (mut digits, mut end, mut longest) = (Vec::new(), from, None);
        let mut closed = !opens;
        while digits.len() < 24 && is_digit(end) {
            digits.push(text[end].is);
            end += 1;
            let long_enough = alone || digits.len() >= SURE;
            if closed
                && long_enough
                && is_edge(text, end)
                && self.numbers.iter().any(|one| one.is(&digits, plus))
            {
                longest = Some(end);
            }
            let between = text[end..].iter().take_while(|one| parts_digits(one));
            let between = between.count();
            if between <= BETWEEN {
                closed = closed || text[end..end + between].iter().any(|one| one.is == ')');
                end += between;
            }
        }
        longest
    }
}

impl Number {
    /// Whether these digits of a text are this number. `plus` says that a `+` stands before them.
    fn is(&self, digits: &[char], plus: bool) -> bool {
        let (digits, whole) = match digits.strip_prefix(&['0', '0']) {
            Some(digits) => (digits, true),
            None => (digits, plus),
        };
        let short = |digits: &[char]| digits.strip_prefix(&['0']).unwrap_or(digits).to_vec();
        // The number behind each country that it can begin with, also as in "+44 (0)20".
        let behind = |digits: &[char]| -> Vec<Vec<char>> {
            let all = (1..=COUNTRY).filter_map(|country| digits.get(country..));
            let all = all.map(short).filter(|one| one.len() >= WITHOUT_COUNTRY);
            all.collect()
        };
        if digits == self.digits {
            return true;
        }
        match (whole, self.whole) {
            (true, true) => (1..=COUNTRY).any(|country| {
                let zero = digits.get(country) == Some(&'0');
                zero && [&digits[..country], &digits[country + 1..]].concat() == self.digits
            }),
            (true, false) => behind(digits).contains(&short(&self.digits)),
            (false, true) => behind(&self.digits).contains(&short(digits)),
            (false, false) => short(digits) == short(&self.digits),
        }
    }
}

fn add<T: PartialEq + Filled>(all: &mut Vec<T>, one: T) {
    if one.is_filled() && !all.contains(&one) {
        all.push(one);
    }
}

/// Nothing would be in every text.
trait Filled {
    fn is_filled(&self) -> bool;
}

impl<T> Filled for Vec<T> {
    fn is_filled(&self) -> bool {
        !self.is_empty()
    }
}

impl Filled for Number {
    fn is_filled(&self) -> bool {
        !self.digits.is_empty()
    }
}

/// Each letter as it is compared: small, and without what stands above or below it.
fn folded(text: &str) -> Vec<Letter> {
    if text.is_ascii() {
        return text
            .bytes()
            .enumerate()
            .map(|(i, b)| Letter {
                is: char::from(b.to_ascii_lowercase()),
                at: i..i + 1,
            })
            .collect();
    }
    let mut all: Vec<Letter> = Vec::new();
    for (at, letter) in text.char_indices() {
        let at = at..at + letter.len_utf8();
        let mut push = |is: char| {
            let more: &[char] = match is {
                'ł' => &['l'],
                'ø' => &['o'],
                'đ' | 'ð' => &['d'],
                'ħ' => &['h'],
                'ı' => &['i'],
                'ß' => &['s', 's'],
                'æ' => &['a', 'e'],
                'œ' => &['o', 'e'],
                'þ' => &['t', 'h'],
                _ => &[is],
            };
            let more = more.iter().map(|is| Letter {
                is: *is,
                at: at.clone(),
            });
            all.extend(more);
        };
        if is_combining_mark(letter) {
            // It belongs to the letter before it.
            if let Some(last) = all.last_mut() {
                last.at.end = at.end;
            }
            continue;
        }
        for small in letter.to_lowercase() {
            decompose_canonical(small, |part| {
                if !is_combining_mark(part) {
                    push(part);
                }
            });
        }
    }
    all
}

fn letters(text: &str) -> Vec<char> {
    folded(text).into_iter().map(|one| one.is).collect()
}

fn words(name: &str) -> Name {
    let (mut all, mut joined): (Name, bool) = (Vec::new(), false);
    let mut inside = false;
    for one in folded(name) {
        if one.is.is_alphanumeric() {
            match all.last_mut().filter(|_| inside) {
                Some((word, _)) => word.push(one.is),
                None => all.push((vec![one.is], joined)),
            }
            (inside, joined) = (true, true);
        } else {
            joined = joined && !one.is.is_whitespace();
            inside = false;
        }
    }
    all
}

fn names_at(names: &[Name], text: &[Letter], at: usize) -> Option<usize> {
    if !is_start(text, at) {
        return None;
    }
    names
        .iter()
        .filter_map(|name| name_at(name, text, at))
        .max()
}

fn name_at(name: &Name, text: &[Letter], at: usize) -> Option<usize> {
    let mut end = at;
    for (place, (word, joined)) in name.iter().enumerate() {
        if place > 0 {
            let is_between =
                |one: &&Letter| one.is.is_whitespace() || "-‐‑–'’`´.,_".contains(one.is);
            let between = text[end..].iter().take_while(is_between).count();
            if between > BETWEEN || between == 0 && !joined {
                return None;
            }
            end += between;
        }
        end = after(text, end, word)?;
    }
    is_edge(text, end).then_some(end)
}

/// Where these letters end if they stand here.
fn after(text: &[Letter], at: usize, letters: &[char]) -> Option<usize> {
    let end = at + letters.len();
    let here = text.get(at..end)?.iter().map(|one| &one.is);
    here.eq(letters).then_some(end)
}

/// What stands between the digits of a number.
fn parts_digits(one: &Letter) -> bool {
    "\u{a0}\u{202f} -‐‑–./()".contains(one.is)
}

/// Whether this text ends with a country, so that the number behind it begins there.
fn has_country(text: &[Letter]) -> bool {
    let back = |from: usize, is: &dyn Fn(&Letter) -> bool| {
        let all = text[..from].iter().rev().take_while(|one| is(one));
        from - all.count()
    };
    let end = back(text.len(), &parts_digits);
    let start = back(end, &|one| one.is.is_ascii_digit());
    let digits: Vec<_> = text[start..end].iter().map(|one| one.is).collect();
    let plus = start > 0 && text[start - 1].is == '+';
    let country = if plus {
        Some(&digits[..])
    } else {
        digits.strip_prefix(&['0', '0'])
    };
    country.is_some_and(|country| (1..=COUNTRY).contains(&country.len()))
}

/// Whether no word goes on here.
fn is_edge(text: &[Letter], at: usize) -> bool {
    text.get(at).is_none_or(|next| !next.is.is_alphanumeric())
}

/// Whether no word began before.
fn is_start(text: &[Letter], at: usize) -> bool {
    let before = at.checked_sub(1).and_then(|at| text.get(at));
    before.is_none_or(|before| !before.is.is_alphanumeric())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn called(names: &[(&str, &str)]) -> Traces {
        let mut traces = Traces::default();
        for (first, last) in names {
            traces.named(first, last);
        }
        traces.settle();
        traces
    }

    fn uncertain<'a>(person: &Traces, text: &'a str) -> Vec<&'a str> {
        Traces::uncertain(text, &[person])
            .into_iter()
            .map(|r| &text[r])
            .collect()
    }

    fn says(traces: &Traces, text: &str) -> String {
        let without = traces.without(text, "X", false);
        without.unwrap_or_else(|| text.to_owned())
    }

    #[test]
    fn a_name_is_found_as_whole_words() {
        let ann = called(&[("Ann", "Lee")]);
        for (text, left) in [
            ("Ann Lee", "X"),
            ("Pilot for ann LEE, again", "Pilot for X, again"),
            ("Ann Lee's pilot", "X's pilot"),
            ("Lee, Ann called. Ann Lee did not", "X called. X did not"),
            ("ann.lee@home.example", "X@home.example"),
            ("Ann\nLee and Ann  Lee", "X and X"),
            ("Ann Leeds and Joann Lee", "Ann Leeds and Joann Lee"),
            ("Ann and Lee", "Ann and Lee"),
            ("Ann", "Ann"),
        ] {
            assert_eq!(says(&ann, text), left);
        }
    }

    #[test]
    fn accents_hyphens_and_apostrophes_make_no_difference() {
        for (first, last, text, left) in [
            ("Zoë", "Nováková", "ZOE NOVAKOVA wrote", "X wrote"),
            (
                "Zoe",
                "Novakova",
                "Zoë Nova\u{301}kova\u{301} wrote",
                "X wrote",
            ),
            ("Łukasz", "Strauß", "lukasz strauss", "X"),
            ("Anne-Marie", "O'Brien", "anne marie o’brien", "X"),
            ("Anne-Marie", "O'Brien", "AnneMarie OBrien", "X"),
            ("Anne Marie", "Berg", "AnneMarie Berg", "AnneMarie Berg"),
            (
                "Žofie",
                "Černá",
                "Účet: Žofie Černá – č. 5",
                "Účet: X – č. 5",
            ),
        ] {
            assert_eq!(says(&called(&[(first, last)]), text), left);
        }
    }

    #[test]
    fn every_name_that_they_had_counts() {
        let twice = called(&[("Ann", "Lee"), ("Ann", "Berg")]);
        assert_eq!(says(&twice, "Ann Lee, now Ann Berg"), "X, now X");
        // Whoever has only one name is called by it.
        assert_eq!(says(&called(&[("Ann", "")]), "Ann, Anna"), "X, Anna");
        let later = called(&[("Ann", ""), ("Ann", "Lee")]);
        assert_eq!(says(&later, "Ann, Ann Lee"), "Ann, X");
        assert_eq!(uncertain(&later, "Ann, Ann Lee"), ["Ann"]);
        assert!(says(&called(&[("", "")]), " ").eq(" "));
    }

    #[test]
    fn one_name_alone_is_for_a_person_to_judge() {
        let ann = called(&[("Ann-Marie", "van Lee")]);
        let text = "ANN-MARIE likes the van. Ann-Marie van Lee, Mr. Lee and Leeds";
        assert_eq!(uncertain(&ann, text), ["ANN-MARIE", "Lee"]);
        let all = ann.without(text, "X", true).unwrap();
        assert_eq!(all, "X likes the van. X, Mr. X and Leeds");
        assert_eq!(uncertain(&called(&[("Ann", "Lee")]), "Ann Lee"), [""; 0]);
    }

    #[test]
    fn an_address_is_found_and_a_longer_one_is_not() {
        let mut traces = Traces::default();
        traces.email("Ann@Lee.example");
        for (text, left) in [
            ("write to ann@lee.example.", "write to X."),
            ("<ANN@LEE.EXAMPLE>", "<X>"),
            ("mailto:ann@lee.example, or", "mailto:X, or"),
            ("joann@lee.example", "joann@lee.example"),
            ("jo.ann@lee.example", "jo.ann@lee.example"),
            ("ann@lee.example.org", "ann@lee.example.org"),
            ("ann@lee.examples", "ann@lee.examples"),
        ] {
            assert_eq!(says(&traces, text), left);
        }
        traces.profile("in/ann-lee");
        for (text, left) in [
            ("https://www.linkedin.com/in/Ann-Lee/", "X"),
            ("see cz.linkedin.com/in/ann-lee?trk=1. Yes", "see X. Yes"),
            ("(linkedin.com/in/ann-lee)", "(X)"),
            (
                "linkedin.com/in/ann-lee-berg",
                "linkedin.com/in/ann-lee-berg",
            ),
        ] {
            assert_eq!(says(&traces, text), left);
        }
    }

    #[test]
    fn a_number_is_found_however_it_is_written() {
        let of = |written: &str| {
            let mut traces = Traces::default();
            traces.number(written);
            traces
        };
        for (saved, text, left) in [
            ("+420 777 123 456", "call 777123456 now", "call X now"),
            ("+420 777 123 456", "00420-777-123-456", "X"),
            ("+420 777 123 456", "420777123456", "X"),
            ("+420 777 123 456", "+420\u{a0}777\u{a0}123\u{a0}456.", "X."),
            ("777 123 456", "+420 777 123 456, 2 seats", "X, 2 seats"),
            ("777 123 456", "tel. (777) 123.456", "tel. X"),
            ("+44 20 7946 0958", "+44 (0)20 7946 0958", "X"),
            ("+44 20 7946 0958", "020 7946 0958", "X"),
            ("020 7946 0958", "+44 20 7946 0958", "X"),
            ("+420 777 123 456", "777 123 456 2026", "X 2026"),
            ("+420 777 123 456", "+421 777 123 456", "+421 777 123 456"),
            ("777 123 456", "00421 777 123 456", "X"),
            ("+420 777 123 456", "00421 777 123 456", "00421 777 123 456"),
            ("+420 777 123 456", "7771234567", "7771234567"),
            ("+420 777 123 456", "1777123456", "1777123456"),
            ("1234", "1234 seats", "1234 seats"),
        ] {
            assert_eq!(says(&of(saved), text), left, "{saved}");
        }
        assert_eq!(uncertain(&of("1234"), "1234 seats, 12345"), ["1234"]);
    }
}
