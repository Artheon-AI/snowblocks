//! The accounts of a server on a Mac: one for each program, which nobody can log in with and which
//! the list of people at the login does not show.
use crate::Problem;
use crate::launchd::tool;
use crate::steps::finish;
use crate::system::Who;

/// Apple's own accounts of services have an underscore too. The group has the same name.
pub(crate) const NAMES: [&str; 3] = [name(Who::Database), name(Who::Server), name(Who::Web)];
/// Below 500 a Mac takes them for its own and hides them. Apple gives out the ones below 400.
const NUMBERS: std::ops::Range<u32> = 400..500;

pub(crate) const fn name(who: Who) -> &'static str {
    match who {
        Who::Database => "_snowblocks_database",
        Who::Server => "_snowblocks",
        Who::Web => "_snowblocks_web",
    }
}

/// All users or groups, with the value of one of their fields. Without those that have none.
fn list(kind: &str, field: &str) -> Vec<(String, u32)> {
    let path = format!("/{kind}");
    let output = tool("dscl").args([".", "-list", &path, field]).output();
    let said = output.map_or_default(|output| output.stdout);
    numbers(&String::from_utf8_lossy(&said))
}

/// The same before a number is chosen. Every Mac has accounts, so none means that it did not say.
fn known(kind: &str, field: &str) -> Result<Vec<(String, u32)>, Problem> {
    let what = "Reading the accounts of this machine";
    let path = format!("/{kind}");
    let output = tool("dscl").args([".", "-list", &path, field]).output();
    let said = finish(what, output)?;
    let all = numbers(&said);
    if all.is_empty() {
        return Err(Problem::failed(what, "dscl named none"));
    }
    Ok(all)
}

/// A name and a number in each line.
fn numbers(said: &str) -> Vec<(String, u32)> {
    let fields = said.lines().map(str::split_whitespace);
    let each = fields.filter_map(|mut fields| {
        let name = fields.next()?.to_owned();
        Some((name, fields.next()?.parse().ok()?))
    });
    each.collect()
}

fn of(all: &[(String, u32)], name: &str) -> Option<u32> {
    let mut all = all.iter();
    all.find_map(|(known, number)| (known == name).then_some(*number))
}

fn number(kind: &str, field: &str, name: &str) -> Option<u32> {
    of(&list(kind, field), name)
}

/// Whether there is such a user or group, also one that is not complete.
pub(crate) fn exists(kind: &str, name: &str) -> bool {
    let path = format!("/{kind}/{name}");
    let output = tool("dscl")
        .args([".", "-read", &path, "RecordName"])
        .output();
    output.is_ok_and(|output| output.status.success())
}

/// The numbers of a user and its group.
pub(crate) fn user(name: &str) -> Option<(u32, u32)> {
    let field = |field| number("Users", field, name);
    Some((field("UniqueID")?, field("PrimaryGroupID")?))
}

fn group(name: &str) -> Option<u32> {
    number("Groups", "PrimaryGroupID", name)
}

/// Whether an account and its group are there and belong together. Whatever makes them can be
/// stopped after the one and before the other.
fn is_whole(name: &str) -> bool {
    let own = user(name).map(|(_, group)| group);
    own.is_some() && own == group(name)
}

pub(crate) fn are_whole() -> bool {
    let member = "-o checkmember -m _snowblocks _snowblocks_database";
    let checks = tool("dseditgroup").args(member.split(' ')).output();
    NAMES.into_iter().all(is_whole) && checks.is_ok_and(|output| output.status.success())
}

/// The highest number that neither a user nor a group has.
fn free(taken: &[(String, u32)]) -> Option<u32> {
    NUMBERS
        .rev()
        .find(|number| !taken.iter().any(|(_, known)| known == number))
}

/// Make whatever our accounts lack. What is there keeps its number, so nothing asks for it a second
/// time, when no answer would look as if it was not there.
pub(crate) fn complete() -> Result<(), Problem> {
    for name in NAMES {
        let what = format!("Making the account {name}");
        let run = |program: &str, arguments: &[&str]| {
            finish(&what, tool(program).args(arguments).output()).map(|_| ())
        };
        let users = known("Users", "UniqueID")?;
        let groups = known("Groups", "PrimaryGroupID")?;
        let all = [&users[..], &groups[..]].concat();
        let none = || Problem::failed(&what, "all numbers for accounts of services are taken");
        let number = if let Some(number) = of(&groups, name) {
            number
        } else {
            let number = free(&all).ok_or_else(none)?;
            let path = format!("/Groups/{name}");
            run("dscl", &[".", "-create", &path, "Password", "*"])?;
            run("dscl", &[".", "-create", &path, "RealName", "Snowblocks"])?;
            // Last, because only with it the group counts as made.
            let number_ = number.to_string();
            run("dscl", &[".", "-create", &path, "PrimaryGroupID", &number_])?;
            number
        };
        let own = of(&users, name);
        let same = !users.iter().any(|(_, known)| *known == number);
        let own = own.or_else(|| if same { Some(number) } else { free(&all) });
        let path = format!("/Users/{name}");
        for (field, value) in [
            ("Password", "*"),
            ("RealName", "Snowblocks"),
            ("IsHidden", "1"),
            ("NFSHomeDirectory", "/var/empty"),
            ("UserShell", "/usr/bin/false"),
            ("PrimaryGroupID", &number.to_string()),
            ("UniqueID", &own.ok_or_else(none)?.to_string()),
        ] {
            run("dscl", &[".", "-create", &path, field, value])?;
        }
    }
    // The socket of PostgreSQL is only for its own group, and for Snowblocks in it.
    let edit = "-o edit -a _snowblocks -t user _snowblocks_database";
    let output = tool("dseditgroup").args(edit.split(' ')).output();
    finish("Letting Snowblocks to its database", output).map(|_| ())
}

/// Remove them. There may be none.
pub(crate) fn remove() -> Result<(), Problem> {
    for name in NAMES {
        for kind in ["Users", "Groups"] {
            if !exists(kind, name) {
                continue;
            }
            let path = format!("/{kind}/{name}");
            let output = tool("dscl").args([".", "-delete", &path]).output();
            finish(&format!("Removing the account {name}"), output).map_err(|problem| {
                if !problem.message.contains("eDSPermissionError") {
                    return problem;
                }
                Problem::new(
                    "not_removed",
                    format!("macOS does not let this terminal remove the account {name}."),
                    "Allow it in System Settings, under Privacy & Security, Full Disk Access. If \
                     you came through SSH, allow that for remote users, under General, Sharing, \
                     Remote Login. Then run this again. It goes on from here.",
                )
            })?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_account_gets_a_number_that_nobody_has() {
        let said = "_postgres              216\nnobody                -2\n\
                    one                    499\ntwo                    498\nthree  501\nhalf\n";
        let taken = numbers(said);
        assert_eq!(taken.len(), 4);
        assert_eq!(free(&taken), Some(497));
        let all: Vec<_> = (400..500).map(|number| (String::new(), number)).collect();
        assert_eq!(free(&all), None);
    }

    /// Every Mac has these.
    #[test]
    #[cfg(target_os = "macos")]
    fn the_accounts_of_this_mac_are_read() {
        assert_eq!(user("root"), Some((0, 0)));
        assert_eq!(user("_www"), Some((70, 70)));
        assert!(is_whole("_www"));
        assert!(exists("Users", "_www") && exists("Groups", "_www"));
        assert!(!exists("Users", "_nobody_has_this"));
        assert_eq!(user("_nobody_has_this"), None);
    }
}
