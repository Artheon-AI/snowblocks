//! The accounts of a server on Linux: one for each program, with a group of the same name.
use super::{done, tool};
use crate::Problem;

/// What the system has under this name or number, in `passwd` or `group`.
pub(super) fn entry(kind: &str, key: &str) -> Option<Vec<String>> {
    let output = tool("getent").args([kind, key]).output().ok()?;
    let line = String::from_utf8(output.stdout).ok()?;
    let fields: Vec<_> = line.trim().split(':').map(ToOwned::to_owned).collect();
    (fields.len() > 2).then_some(fields)
}

/// The numbers of a user and its group. There may be no group with that number.
pub(super) fn user(name: &str) -> Option<(u32, u32)> {
    let fields = entry("passwd", name)?;
    let number = |at: usize| fields.get(at)?.parse().ok();
    Some((number(2)?, number(3)?))
}

fn group(name: &str) -> Option<u32> {
    entry("group", name)?.get(2)?.parse().ok()
}

/// Whether an account and its group are there and belong together. Whatever makes them can be
/// stopped after the one and before the other.
pub(super) fn is_whole(name: &str) -> bool {
    let own = user(name).map(|(_, group)| group);
    own.is_some() && own == group(name)
}

/// Make whatever an account of ours lacks. What is there keeps its number, if nobody else got it.
pub(super) fn complete(name: &str) -> Result<(), Problem> {
    let account = user(name);
    if group(name).is_none() {
        let mut groupadd = tool("groupadd");
        groupadd.arg("--system");
        if let Some((_, number)) = account.map(|(user, group)| (user, group.to_string()))
            && entry("group", &number).is_none()
        {
            groupadd.args(["--gid", &number]);
        }
        done(
            &format!("Making the group {name}"),
            groupadd.arg(name).output(),
        )?;
    }
    if account.is_none() {
        let mut useradd = tool("useradd");
        useradd.args(["--system", "--gid", name, "--no-create-home"]);
        useradd.args(["--home-dir", "/nonexistent"]);
        useradd.args(["--shell", "/usr/sbin/nologin", name]);
        done(&format!("Making the account {name}"), useradd.output())?;
    }
    if !is_whole(name) {
        let output = tool("usermod").args(["--gid", name, name]).output();
        done(&format!("Giving {name} its group"), output)?;
    }
    Ok(())
}
