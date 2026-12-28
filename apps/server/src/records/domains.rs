//! Web domains, and which of them say nothing about whose they are.
use url::Host;

/// Hosts that many share, so an address there belongs to nobody in particular. The list is never
/// complete. Each is compared whole, because what stands before it can be one business of its own.
const SHARED: &[(&str, &[&str])] = &[
    (
        "free mail",
        &[
            "126.com",
            "163.com",
            "aol.com",
            "atlas.cz",
            "azet.sk",
            "centrum.cz",
            "centrum.sk",
            "email.cz",
            "fastmail.com",
            "freemail.hu",
            "gmail.com",
            "gmx.at",
            "gmx.ch",
            "gmx.com",
            "gmx.de",
            "gmx.net",
            "googlemail.com",
            "hey.com",
            "hotmail.co.uk",
            "hotmail.com",
            "hotmail.de",
            "hotmail.es",
            "hotmail.fr",
            "hotmail.it",
            "icloud.com",
            "inbox.lv",
            "interia.pl",
            "laposte.net",
            "libero.it",
            "live.co.uk",
            "live.com",
            "live.fr",
            "mac.com",
            "mail.com",
            "mail.ru",
            "me.com",
            "msn.com",
            "naver.com",
            "o2.pl",
            "onet.pl",
            "orange.fr",
            "outlook.com",
            "outlook.cz",
            "outlook.de",
            "outlook.fr",
            "pm.me",
            "post.cz",
            "proton.me",
            "protonmail.com",
            "qq.com",
            "seznam.cz",
            "t-online.de",
            "tuta.com",
            "tutanota.com",
            "volny.cz",
            "web.de",
            "wp.pl",
            "yahoo.co.uk",
            "yahoo.com",
            "yahoo.de",
            "yahoo.es",
            "yahoo.fr",
            "yahoo.it",
            "yandex.com",
            "yandex.ru",
            "zoho.com",
            "zoznam.sk",
        ],
    ),
    (
        "a social network",
        &[
            "bsky.app",
            "discord.gg",
            "facebook.com",
            "fb.com",
            "instagram.com",
            "linkedin.com",
            "m.facebook.com",
            "medium.com",
            "pinterest.com",
            "reddit.com",
            "substack.com",
            "t.me",
            "threads.net",
            "tiktok.com",
            "twitter.com",
            "x.com",
            "xing.com",
            "youtube.com",
        ],
    ),
    (
        "a site builder or a host of pages",
        &[
            "about.me",
            "blogspot.com",
            "carrd.co",
            "docs.google.com",
            "etsy.com",
            "framer.website",
            "github.com",
            "github.io",
            "linktr.ee",
            "myshopify.com",
            "netlify.app",
            "notion.site",
            "pages.dev",
            "sites.google.com",
            "squarespace.com",
            "vercel.app",
            "webflow.io",
            "webnode.com",
            "webnode.cz",
            "weebly.com",
            "wix.com",
            "wixsite.com",
            "wordpress.com",
        ],
    ),
];

/// Parts of an ending that businesses in one country share, as in `northwind.co.uk`.
const SECOND: [&str; 12] = [
    "ac", "co", "com", "edu", "go", "gov", "gv", "ne", "net", "or", "org", "plc",
];

/// What many share at this host. None if it can belong to one business.
pub(super) fn why_shared(key: &str) -> Option<&'static str> {
    let mut all = SHARED.iter();
    let (why, _) = all.find(|(_, hosts)| hosts.contains(&key))?;
    Some(why)
}

/// The domain in the address of a page, or in what stands behind the `@`: how it is compared, and
/// as somebody typed it. None if there is none.
pub(super) fn read(typed: &str) -> Option<(String, String)> {
    let page = match typed.split_once("://") {
        Some((scheme, page)) if ["http", "https"].contains(&&*scheme.to_ascii_lowercase()) => page,
        Some(_) => return None,
        None => typed,
    };
    let host = page.split(['/', '?', '#']).next()?;
    let host = host.rsplit_once(':').map_or(host, |(host, _)| host);
    let host = host.to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let host = host.strip_suffix('.').unwrap_or(host);
    let Host::Domain(key) = Host::parse(host).ok()? else {
        return None;
    };
    let labels: Vec<_> = key.split('.').collect();
    let fits = |label: &&str| {
        let mut letters = label.chars();
        !label.is_empty()
            && label.len() <= 63
            && letters.all(|letter| letter.is_ascii_alphanumeric() || letter == '-')
    };
    let ends = labels.last()?.chars().any(char::is_alphabetic);
    (labels.len() > 1 && key.len() <= 253 && ends && labels.iter().all(fits))
        .then(|| (key.clone(), host.to_owned()))
}

/// What to call whoever has this domain: the words before its ending. `halden-robotics.example` is
/// Halden Robotics. The page says the same before it is saved.
pub(crate) fn name(written: &str) -> String {
    let mut labels: Vec<_> = written.split('.').collect();
    let last = labels.pop().unwrap_or_default();
    if last.len() == 2 && labels.len() > 1 && labels.last().is_some_and(|one| SECOND.contains(one))
    {
        labels.pop();
    }
    let words = labels.last().copied().unwrap_or(last);
    let words = words.split('-').filter(|word| !word.is_empty());
    let words: Vec<String> = words
        .map(|word| {
            let mut letters = word.chars();
            let first = letters.next().into_iter().flat_map(char::to_uppercase);
            first.chain(letters).collect()
        })
        .collect();
    words.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_domain_is_the_same_however_it_is_written() {
        for (typed, key, written) in [
            (
                "Northwind.example",
                "northwind.example",
                "northwind.example",
            ),
            (
                "https://www.Northwind.example/about?a=b",
                "northwind.example",
                "northwind.example",
            ),
            (
                "northwind.example:8080",
                "northwind.example",
                "northwind.example",
            ),
            (
                "PŘÍKLAD.example",
                "xn--pklad-zsa96e.example",
                "příklad.example",
            ),
            // A subdomain is another one.
            (
                "shop.northwind.example.",
                "shop.northwind.example",
                "shop.northwind.example",
            ),
        ] {
            let read = read(typed).unwrap();
            assert_eq!(read, (key.to_owned(), written.to_owned()), "{typed}");
        }
        for wrong in [
            "",
            "northwind",
            "127.0.0.1",
            "[::1]",
            "north wind.example",
            "ftp://northwind.example",
            "javascript:alert(1)",
            "nora@northwind.example",
            "a..example",
        ] {
            assert_eq!(read(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn what_many_share_identifies_nobody() {
        assert_eq!(why_shared("gmail.com"), Some("free mail"));
        assert_eq!(why_shared("facebook.com"), Some("a social network"));
        // One business can have its page there.
        assert_eq!(why_shared("northwind.wixsite.com"), None);
        assert_eq!(why_shared("northwind.example"), None);
    }

    #[test]
    fn a_domain_gives_a_name() {
        for (domain, called) in [
            ("northwind.co.uk", "Northwind"),
            ("mail.acme.example", "Acme"),
            ("příklad.example", "Příklad"),
            ("co.uk", "Co"),
            ("berg-studio.example", "Berg Studio"),
        ] {
            assert_eq!(name(domain), called);
        }
    }
}
