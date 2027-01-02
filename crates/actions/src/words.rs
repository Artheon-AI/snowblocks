//! How a sentence says a time, a role and a few names.

/// `2030-01-31T09:30:00.000Z` for people.
pub fn time(at: &str) -> String {
    match (at.get(..10), at.get(11..16)) {
        (Some(day), Some(time)) => format!("{day} {time} UTC"),
        _ => at.to_owned(),
    }
}

/// A day such as `2026-12-24` as a sentence has it: `24 Dec`.
pub fn day(day: &str) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let mut parts = day.split('-').skip(1).map(str::parse::<usize>);
    match (parts.next(), parts.next()) {
        (Some(Ok(month @ 1..=12)), Some(Ok(day))) => format!("{day} {}", MONTHS[month - 1]),
        _ => day.to_owned(),
    }
}

/// A role as the app writes it in a sentence.
pub fn with_article(role: &str) -> &str {
    match role {
        "owner" => "the Owner",
        "admin" => "an Admin",
        "editor" => "an Editor",
        "viewer" => "a Viewer",
        other => other,
    }
}

/// A role as the app writes it in a list.
pub fn role_name(role: &str) -> &str {
    with_article(role)
        .split_once(' ')
        .map_or(role, |(_, name)| name)
}

/// A few names as a sentence has them.
pub fn names<T: ToString>(all: &[T]) -> String {
    const FEW: usize = 5;
    let (shown, more) = all.split_at(all.len().min(FEW));
    let mut shown: Vec<_> = shown.iter().map(ToString::to_string).collect();
    match more.len() {
        0 => {}
        1 => shown.push("one more".to_owned()),
        more => shown.push(format!("{more} more")),
    }
    match shown.split_last() {
        Some((last, [])) => last.clone(),
        Some((last, before)) => format!("{} and {last}", before.join(", ")),
        None => "nobody".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sentence_names_a_few_people() {
        assert_eq!(names::<&str>(&[]), "nobody");
        assert_eq!(names(&["cam"]), "cam");
        assert_eq!(names(&["bea", "cam", "dev"]), "bea, cam and dev");
        let many = ["a", "b", "c", "d", "e", "f", "g"];
        assert_eq!(names(&many[..6]), "a, b, c, d, e and one more");
        assert_eq!(names(&many), "a, b, c, d, e and 2 more");
    }
}

/// A choice has the same name across clients, regardless of spacing,
/// capitalisation or accents.
pub fn option_name(name: &str) -> String {
    use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect()
}
